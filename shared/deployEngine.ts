import { createReadStream, existsSync, unlinkSync, statSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { randomBytes } from 'crypto'
import { Client, type ConnectConfig } from 'ssh2'
import type { DeployConfig, BackendItem, FrontendItem } from './types'
import {
  effectiveFrontendRemoteLayout,
  listFrontendDistManifest,
  validateFrontendLayoutConfig
} from './frontendRemoteLayout'
import type { TargetBackupContext } from './deployRunServices'
import { buildBackupContextForBackend, buildBackupContextForFrontend } from './deployTargetBackup'
import { runNpmBuild, runProcess } from './processRunner'
import { stripAnsi } from './ansi'
import { loadPrivateKeyForSsh2 } from './ppkKey'
import { createHostVerifier } from './hostVerifier'
import {
  assertSafeFolderName,
  assertValidRemotePath,
  buildBackendInstallScript,
  BACKEND_RESTORE_EXIT_NO_PREVIOUS,
  buildBackendRestoreScript,
  buildCurlHttpStatusScript,
  buildFinalizeScript,
  buildFrontendInstallScript,
  buildRestartScript,
  parseInstallPlan,
  quoteShellSingle,
  type RollbackPlanItem
} from './deployRemoteScripts'
import { installSwapAsideReady } from './deploySwapScripts'
import type { InstallSwapItem } from './deploySwapScripts'
import { effectiveBackupEnabled } from './deployBackupConfig'
import { resolveExecStreamClose } from './sshExecStream'
import type { DeployRunServices, RemoteBackupExec } from './deployRunServices'
import {
  buildLegacyRemoteDeleteScript,
  buildLegacyRemoteProbeScript,
  legacyWhitelistForBackend,
  legacyWhitelistForFrontend,
  parseLegacyRemoteProbe
} from './legacyServerCleanup'
import {
  buildRemoteDepProbeScript,
  depsManifestChanged,
  effectiveInstallDepsMode,
  localBackendDepHashes,
  parseRemoteDepProbe,
  type RemoteDepSnapshot
} from './backendDeps'
import { isDependenciesLiveUntouched } from './deployFailure'
import {
  evaluatePm2Health,
  findPm2ProcessesByName,
  parsePm2Jlist,
  type Pm2ProcessInfo
} from './pm2Json'

export interface DeployConnectionSettings {
  keyPath: string
  defaultUser: string
  knownHosts: Record<string, string>
  onKnownHostsChanged?: (hosts: Record<string, string>) => void
}

type PreparedBackend = {
  backend: BackendItem
  rootFiles: string[]
  localArchive: string
  label: string
  target: string
  depsChangedBeforeSwap: boolean
  hasLockFile: boolean
  installPlan: RollbackPlanItem[]
}

export class DeployEngine {
  private readonly tempFiles: string[] = []

  constructor(
    private readonly projectDir: string,
    private readonly cfg: DeployConfig,
    private readonly settings: DeployConnectionSettings,
    private readonly passphrase: string,
    private readonly log: (line: string) => void,
    private readonly nodeBinPath?: string | null,
    private readonly services?: DeployRunServices,
    private readonly abortSignal?: AbortSignal
  ) {}

  private ensureNotAborted(): void {
    if (this.abortSignal?.aborted) throw new Error('Deploy cancelled by user.')
  }

  private wireSshAbort(ssh: Client): void {
    if (!this.abortSignal) return
    const onAbort = () => {
      try {
        ssh.end()
      } catch {
        /* ignore */
      }
    }
    this.abortSignal.addEventListener('abort', onAbort, { once: true })
    ssh.once('close', () => this.abortSignal?.removeEventListener('abort', onAbort))
  }

  validate(): void {
    if (!this.cfg.host?.trim()) throw new Error('deploy.config.json: "host" is empty.')

    if (this.cfg.frontends.length === 0 && this.cfg.backends.length === 0) {
      throw new Error('Config has no frontends or backends.')
    }

    for (const f of this.cfg.frontends) {
      const path = f.remotePath?.trim()
      if (!path) {
        throw new Error(`'${f.local}' is missing required "remotePath" (absolute server path).`)
      }
      assertValidRemotePath(path, f.local)
      assertSafeFolderName(f.distFolder, 'distFolder', f.local)
      validateFrontendLayoutConfig(f)
    }

    for (const b of this.cfg.backends) {
      const path = b.remotePath?.trim()
      if (!path) {
        throw new Error(`'${b.local}' is missing required "remotePath" (absolute server path).`)
      }
      assertValidRemotePath(path, b.local)
      assertSafeFolderName(b.sourceFolder, 'sourceFolder', b.local)
      if (!b.pm2?.trim()) throw new Error(`Backend '${b.local}' has no "pm2" name.`)
    }

    if (!existsSync(this.settings.keyPath)) {
      throw new Error('Private key file not found. Set it on this project in Settings.')
    }

    const sshUser = this.cfg.user?.trim() || this.settings.defaultUser?.trim() || ''
    if (!sshUser) {
      throw new Error(
        'No SSH user configured. Set "user" in deploy.config.json or SSH user for this environment in Projects.'
      )
    }
  }

  private q(s: string): string {
    return quoteShellSingle(s)
  }

  /** Server directory for a frontend/backend entry (app root on the droplet). */
  private resolveItemRemotePath(item: Pick<FrontendItem, 'local' | 'remotePath'>): string {
    const path = item.remotePath?.trim()
    if (!path) {
      throw new Error(`'${item.local}' is missing required "remotePath".`)
    }
    return path.replace(/\/+$/, '')
  }

  private async makeConnectConfig(): Promise<ConnectConfig> {
    const user = this.cfg.user?.trim() || this.settings.defaultUser
    const privateKey = await loadPrivateKeyForSsh2(this.settings.keyPath, this.passphrase)
    const hostVerifier = createHostVerifier({
      host: this.cfg.host,
      port: this.cfg.port || 22,
      knownHosts: this.settings.knownHosts,
      mode: 'deploy-auto-trust',
      onKnownHostsChanged: this.settings.onKnownHostsChanged,
      log: (line) => this.log(line)
    })

    return {
      host: this.cfg.host,
      port: this.cfg.port || 22,
      username: user,
      privateKey,
      passphrase: this.passphrase || undefined,
      readyTimeout: 25_000,
      hostVerifier: hostVerifier.verifier
    }
  }

  private connect(): Client {
    return new Client()
  }

  private execRemoteWithCode(
    ssh: Client,
    script: string
  ): Promise<{ code: number; stdout: string; stderr: string }> {
    const init = this.cfg.shellInit?.trim() ? this.cfg.shellInit + '\n' : ''
    const cmd = `bash -lc ${this.q(init + script)}`
    if (this.abortSignal?.aborted) {
      return Promise.reject(new Error('Deploy cancelled by user.'))
    }
    return new Promise((resolve, reject) => {
      ssh.exec(cmd, (err, stream) => {
        if (err) return reject(err)
        let stdout = ''
        let stderr = ''
        let settled = false
        const finish = (fn: () => void) => {
          if (settled) return
          settled = true
          this.abortSignal?.removeEventListener('abort', onAbort)
          fn()
        }
        const onAbort = () => {
          try {
            stream.close()
          } catch {
            /* ignore */
          }
          finish(() => reject(new Error('Deploy cancelled by user.')))
        }
        stream.on('data', (d: Buffer) => {
          stdout += d.toString('utf8')
        })
        stream.stderr.on('data', (d: Buffer) => {
          stderr += d.toString('utf8')
        })
        this.abortSignal?.addEventListener('abort', onAbort, { once: true })
        void resolveExecStreamClose(
          stream as NodeJS.EventEmitter & {
            exitCode?: number | null
            signal?: string | null
            readableEnded?: boolean
          }
        )
          .then(({ exitCode }) => {
            if (this.abortSignal?.aborted) {
              finish(() => reject(new Error('Deploy cancelled by user.')))
              return
            }
            finish(() => resolve({ code: exitCode ?? 0, stdout, stderr }))
          })
          .catch((e) => finish(() => reject(e)))
      })
    })
  }

  private execRemote(ssh: Client, script: string): Promise<string> {
    return this.execRemoteWithCode(ssh, script).then(({ code, stdout, stderr }) => {
      if (code !== 0) {
        throw new Error(`Remote command failed (exit ${code}): ${stderr} ${stdout}`.trim())
      }
      return stdout
    })
  }

  createRemoteBackupExec(ssh: Client): RemoteBackupExec {
    const init = this.cfg.shellInit?.trim() ? this.cfg.shellInit + '\n' : ''
    const wrap = (script: string) => `bash -lc ${this.q(init + script)}`
    return {
      execCapture: async (script) => {
        const { code, stdout, stderr } = await this.execRemoteWithCode(ssh, script)
        return { code, stdout, stderr }
      },
      execStream: (script) =>
        new Promise((resolve, reject) => {
          ssh.exec(wrap(script), (err, stream) => {
            if (err) return reject(err)
            const stderr: string[] = []
            stream.stderr.on('data', (d: Buffer) => {
              stderr.push(d.toString('utf8'))
            })
            const close = resolveExecStreamClose(
              stream as unknown as NodeJS.EventEmitter & {
                exitCode?: number | null
                signal?: string | null
                readableEnded?: boolean
              }
            )
            resolve({ stdout: stream, stderr, close })
          })
        })
    }
  }

  private async runInstallScript(ssh: Client, script: string): Promise<RollbackPlanItem[]> {
    const { code, stdout, stderr } = await this.execRemoteWithCode(ssh, script)
    const merged = `${stdout}\n${stderr}`
    const plan = parseInstallPlan(merged)
    if (code !== 0) {
      if (plan.length > 0 && installSwapAsideReady(`${stderr}\n${stdout}`)) {
        return plan
      }
      const msg = `Remote command failed (exit ${code}): ${stderr} ${stdout}`.trim()
      if (isDependenciesLiveUntouched(msg)) {
        throw new Error(`Dependencies install failed; live version untouched.`)
      }
      throw new Error(msg)
    }
    return plan
  }

  private async finalizeAside(ssh: Client, target: string, label: string): Promise<void> {
    this.log(`▶ Finalize aside (${label})`)
    await this.execRemote(ssh, buildFinalizeScript(target))
  }

  private async runPreDeployBackup(
    ssh: Client,
    ctx: import('./deployRunServices').TargetBackupContext
  ): Promise<string | null> {
    const svc = this.services
    if (!svc?.runTargetBackup) return null
    if (!effectiveBackupEnabled(this.cfg.backup)) {
      this.log(
        `⚠ ${ctx.label}: local backup disabled in deploy.config.json — the server aside is the only safety net.`
      )
      return null
    }
    let backupsRoot = svc.ensureBackupRoot ? await svc.ensureBackupRoot() : null
    if (!backupsRoot) {
      if (svc.onBackupFailure) {
        const choice = await svc.onBackupFailure('No backups folder selected.', ctx.label)
        if (choice === 'cancel') {
          throw new Error('Deploy cancelled: no backups folder selected.')
        }
        return null
      }
      throw new Error('No backups folder selected for local backup.')
    }
    this.log(`▶ Local backup before upload (${ctx.label})…`)
    const exec = this.createRemoteBackupExec(ssh)
    const result = await svc.runTargetBackup(ssh, exec, ctx)
    if (result.status === 'verified') {
      this.log(`✔ Local backup ${result.backupId} (${ctx.label})`)
      return result.backupId
    }
    if (result.status === 'skipped') {
      this.log(`— Local backup skipped (${ctx.label}): nothing on server to archive yet.`)
      return null
    }
    if (result.status === 'failed') {
      const choice = svc.onBackupFailure
        ? await svc.onBackupFailure(result.error, ctx.label)
        : 'cancel'
      if (choice === 'cancel') {
        throw new Error('Deploy cancelled after backup failure.')
      }
      this.log(`⚠ Continuing without local backup (${ctx.label}): ${result.error}`)
      return null
    }
    return null
  }

  private async maybeLegacyCleanup(
    ssh: Client,
    target: string,
    label: string,
    whitelist: readonly string[],
    hadVerifiedBackup: boolean
  ): Promise<void> {
    const svc = this.services
    if (!hadVerifiedBackup || !svc || svc.legacyCleanupDeclined || !svc.onLegacyCleanup) return
    const probe = buildLegacyRemoteProbeScript(target, whitelist)
    const { stdout } = await this.execRemoteWithCode(ssh, probe).catch(() => ({
      code: 0,
      stdout: '',
      stderr: ''
    }))
    const items = parseLegacyRemoteProbe(stdout)
    if (!items.length) return
    const choice = await svc.onLegacyCleanup({ targetLabel: label, items })
    if (choice !== 'delete') return
    this.log(`▶ Removing legacy .old items on server (${label})…`)
    await this.execRemote(ssh, buildLegacyRemoteDeleteScript(target, items.map((i) => i.name)))
  }

  async buildFrontends(): Promise<void> {
    for (const f of this.cfg.frontends) {
      this.ensureNotAborted()
      const dir = join(this.projectDir, f.local)
      if (!existsSync(dir)) throw new Error(`Frontend folder not found: ${dir}`)

      this.log(`▶ Building ${f.local}: ${f.build}`)
      const { code } = await runNpmBuild(f.build, dir, this.log, this.nodeBinPath, this.abortSignal)
      if (code !== 0) throw new Error(`Build failed in ${f.local}. Nothing was uploaded.`)

      if (!existsSync(join(dir, f.distFolder))) {
        throw new Error(`Build finished but '${f.distFolder}' was not created in ${f.local}.`)
      }
    }
  }

  private static readonly BACKEND_ROOT_FILES = [
    'package.json',
    'package-lock.json',
    'server.js'
  ] as const

  private async packAsync(baseDir: string, ...items: string[]): Promise<string> {
    const archive = join(tmpdir(), `deployhub_${randomBytes(16).toString('hex')}.tgz`)
    const { code, output } = await runProcess(
      'tar',
      ['-czf', archive, '-C', baseDir, ...items],
      baseDir,
      undefined,
      null,
      this.abortSignal
    )
    if (code !== 0) throw new Error('Packing failed: ' + output.trim())
    this.tempFiles.push(archive)
    return archive
  }

  private async packDistContentsAsync(distDir: string): Promise<string> {
    const archive = join(tmpdir(), `deployhub_${randomBytes(16).toString('hex')}.tgz`)
    const { code, output } = await runProcess(
      'tar',
      ['-czf', archive, '-C', distDir, '.'],
      distDir,
      undefined,
      null,
      this.abortSignal
    )
    if (code !== 0) throw new Error('Packing failed: ' + output.trim())
    this.tempFiles.push(archive)
    return archive
  }

  private async prepareFrontendJob(f: FrontendItem): Promise<{
    f: FrontendItem
    label: string
    localArchive: string
    target: string
    swapNames: string[]
    installItems: InstallSwapItem[]
    archiveDirs: string[]
    archiveFiles: string[]
  }> {
    const localRoot = join(this.projectDir, f.local)
    const distPath = join(localRoot, f.distFolder)
    const target = this.resolveItemRemotePath(f)
    const layout = effectiveFrontendRemoteLayout(f)

    if (layout === 'nested') {
      this.log(`▶ Packing ${f.local}/${f.distFolder}`)
      const localArchive = await this.packAsync(localRoot, f.distFolder)
      return {
        f,
        label: `frontend ${f.local} → ${target}/${f.distFolder}`,
        localArchive,
        target,
        swapNames: [f.distFolder],
        installItems: [{ name: f.distFolder, kind: 'dir' }],
        archiveDirs: [f.distFolder],
        archiveFiles: []
      }
    }

    const preserve = f.preserveRemote ?? []
    if (preserve.length) {
      this.log(`▶ Packing ${f.local}/${f.distFolder} (flat → ${target}/, keep ${preserve.join(', ')})`)
    } else {
      this.log(`▶ Packing ${f.local}/${f.distFolder} (flat → ${target}/)`)
    }
    const manifest = listFrontendDistManifest(distPath, preserve)
    const localArchive = await this.packDistContentsAsync(distPath)
    return {
      f,
      label: `frontend ${f.local} → ${target}/ (dist contents)`,
      localArchive,
      target,
      swapNames: manifest.swapNames,
      installItems: manifest.items,
      archiveDirs: manifest.archiveDirs,
      archiveFiles: manifest.archiveFiles
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }

  private async fetchPm2List(ssh: Client): Promise<Pm2ProcessInfo[]> {
    const out = await this.execRemote(ssh, 'pm2 jlist')
    return parsePm2Jlist(out)
  }

  private async rollbackBackendWithReport(
    ssh: Client,
    b: BackendItem,
    rootFiles: readonly string[],
    plan?: readonly RollbackPlanItem[]
  ): Promise<string> {
    const target = this.resolveItemRemotePath(b)
    const script = buildBackendRestoreScript({
      target,
      sourceFolder: b.sourceFolder,
      rootFiles,
      plan
    })
    const { code, stderr, stdout } = await this.execRemoteWithCode(ssh, script)
    const merged = `${stderr}\n${stdout}`.trim()
    const restored = [...merged.matchAll(/RESTORED:([^\s]+)/g)].map((m) => m[1]!)
    const skipped = [...merged.matchAll(/SKIPPED:([^\n]+)/g)].map((m) => m[1]!.trim())

    let restoreSummary: string
    if (code === BACKEND_RESTORE_EXIT_NO_PREVIOUS) {
      const hint = this.services?.latestLocalBackupHint?.(`backend:${b.local}`)
      restoreSummary = hint
        ? `Health check failed and there was no server aside to roll back from. Latest local backup: ${hint}.`
        : 'Health check failed and there was no server aside to roll back from (no local backup hint).'
    } else if (code !== 0) {
      restoreSummary = `Rollback script failed (exit ${code}).`
    } else if (restored.length) {
      restoreSummary = `Rollback restored: ${restored.join(', ')}.`
    } else {
      restoreSummary = 'Rollback completed with no items restored.'
    }
    if (skipped.length) {
      restoreSummary += ` Skipped: ${skipped.join('; ')}.`
    }

    let restartSummary = 'pm2 restart after rollback: ok.'
    try {
      const restartScript = buildRestartScript({ backendRoot: target, pm2Name: b.pm2 })
      await this.execRemote(ssh, restartScript)
    } catch (ex) {
      restartSummary = `pm2 restart after rollback failed: ${(ex as Error).message}`
    }
    return `${restoreSummary} ${restartSummary}`
  }

  private async verifyBackendHealth(
    ssh: Client,
    b: BackendItem,
    rootFiles: readonly string[],
    beforeList: Pm2ProcessInfo[],
    installPlan: readonly RollbackPlanItem[]
  ): Promise<void> {
    const health = b.health
    if (health?.enabled === false) return

    const waitSec = health?.waitSeconds ?? 8
    this.log(`⏳ Health check: waiting ${waitSec}s for ${b.pm2}…`)
    await this.sleep(waitSec * 1000)

    const afterList = await this.fetchPm2List(ssh)
    const now = Date.now()
    const pm2Check = evaluatePm2Health(b.pm2, beforeList, afterList, now)
    if (!pm2Check.ok) {
      await this.logPm2Tail(ssh, b.pm2)
      const rollbackReport = await this.rollbackBackendWithReport(ssh, b, rootFiles, installPlan)
      throw new Error(`Health check failed for ${b.pm2}: ${pm2Check.message} ${rollbackReport}`)
    }

    const httpUrl = health?.httpUrl?.trim()
    if (!httpUrl) return

    const expect = health?.expectStatus ?? 200
    let code = ''
    for (let attempt = 1; attempt <= 3; attempt++) {
      code = (await this.execRemote(ssh, buildCurlHttpStatusScript(httpUrl))).trim()
      if (code === String(expect)) return
      if (attempt < 3) await this.sleep(2000)
    }

    await this.logPm2Tail(ssh, b.pm2)
    const rollbackReport = await this.rollbackBackendWithReport(ssh, b, rootFiles, installPlan)
    throw new Error(
      `Health check failed for ${b.pm2}: HTTP ${httpUrl} returned ${code || 'error'}, expected ${expect}. ${rollbackReport}`
    )
  }

  private async logPm2Tail(ssh: Client, name: string): Promise<void> {
    try {
      const out = await this.execRemote(ssh, `pm2 logs ${this.q(name)} --nostream --lines 40`)
      this.log(`— pm2 logs (${name}, last 40 lines) —`)
      for (const line of out.split('\n')) {
        const clean = stripAnsi(line).replace(/\r$/, '')
        if (clean.trim()) this.log(clean)
      }
    } catch {
      this.log(`(could not fetch pm2 logs for ${name})`)
    }
  }

  private async fetchRemoteDepSnapshot(ssh: Client, remoteRoot: string): Promise<RemoteDepSnapshot> {
    const out = await this.execRemote(ssh, buildRemoteDepProbeScript(remoteRoot))
    return parseRemoteDepProbe(out)
  }

  private async measureBackendDepsChanged(ssh: Client, b: BackendItem): Promise<boolean> {
    const localRoot = join(this.projectDir, b.local)
    if (!existsSync(join(localRoot, 'package.json'))) return false
    const local = localBackendDepHashes(localRoot)
    const remote = await this.fetchRemoteDepSnapshot(ssh, this.resolveItemRemotePath(b))
    return depsManifestChanged(local, remote)
  }

  private async enforceInstallDepsBeforeSwap(ssh: Client, b: BackendItem, changed: boolean): Promise<void> {
    if (effectiveInstallDepsMode(b.installDeps) !== 'fail' || !changed) return
    throw new Error(
      `Dependencies: package.json/lock changed or node_modules missing for '${b.local}'; run npm install on the server or set installDeps to "auto".`
    )
  }

  private logInstallDepsWarn(b: BackendItem, changed: boolean): void {
    if (effectiveInstallDepsMode(b.installDeps) !== 'warn' || !changed) return
    this.log(
      `⚠ ${b.local}: package.json or package-lock.json differs from the server, or node_modules is missing. If you added dependencies, run 'npm install' on the server.`
    )
  }

  async uploadAndRestart(): Promise<void> {
    try {
      const frontendJobs: Awaited<ReturnType<DeployEngine['prepareFrontendJob']>>[] = []
      const backendPlans: PreparedBackend[] = []

      for (const f of this.cfg.frontends) {
        this.ensureNotAborted()
        frontendJobs.push(await this.prepareFrontendJob(f))
      }

      for (const b of this.cfg.backends) {
        this.ensureNotAborted()
        const backendDir = join(this.projectDir, b.local)
        const srcDir = join(backendDir, b.sourceFolder)
        if (!existsSync(srcDir)) throw new Error(`Backend source not found: ${srcDir}`)
        const rootFiles: string[] = []
        for (const file of DeployEngine.BACKEND_ROOT_FILES) {
          const path = join(backendDir, file)
          if (!existsSync(path)) {
            throw new Error(`Backend '${b.local}' is missing required file: ${file}`)
          }
          rootFiles.push(file)
        }
        const packLabel = [b.sourceFolder, ...rootFiles].join(', ')
        this.log(`▶ Packing ${b.local} (${packLabel})`)
        const archive = await this.packAsync(backendDir, b.sourceFolder, ...rootFiles)
        const target = this.resolveItemRemotePath(b)
        const localHashes = localBackendDepHashes(backendDir)
        backendPlans.push({
          backend: b,
          rootFiles,
          localArchive: archive,
          label: `backend ${b.local} → ${target}`,
          target,
          hasLockFile: localHashes.hasLockFile,
          depsChangedBeforeSwap: false,
          installPlan: []
        })
      }

      this.log(`▶ Connecting to ${this.cfg.host}…`)
      const connectConfig = await this.makeConnectConfig()

      await new Promise<void>((resolve, reject) => {
        const ssh = this.connect()
        this.wireSshAbort(ssh)

        ssh.on('ready', async () => {
          try {
            this.log('Connected.')
            const verifiedBackupByTarget = new Map<string, string>()
            let anyVerifiedBackup = false

            const rememberBackup = (ctx: TargetBackupContext, backupId: string | null) => {
              if (backupId) {
                verifiedBackupByTarget.set(ctx.targetId, backupId)
                anyVerifiedBackup = true
              }
            }

            for (const job of frontendJobs) {
              this.ensureNotAborted()
              const ctx = buildBackupContextForFrontend(job.f, job.swapNames)
              const backupId = await this.runPreDeployBackup(ssh, ctx)
              rememberBackup(ctx, backupId)
              if (backupId) {
                await this.maybeLegacyCleanup(
                  ssh,
                  job.target,
                  ctx.label,
                  legacyWhitelistForFrontend(job.f.distFolder),
                  true
                )
              }

              const remoteTmp = `/tmp/deployhub_${randomBytes(16).toString('hex')}.tgz`
              const kb = Math.floor(statSync(job.localArchive).size / 1024)
              this.log(`↑ Uploading ${job.label} (${kb} KB)`)
              try {
                await this.sftpUpload(ssh, job.localArchive, remoteTmp)
              } catch (uploadErr) {
                await this.removeRemoteFile(ssh, remoteTmp).catch(() => {})
                throw uploadErr
              }
              this.log(`⚙ Installing ${job.label}`)
              try {
                await this.runInstallScript(
                  ssh,
                  buildFrontendInstallScript({
                    target: job.target,
                    tmpArchive: remoteTmp,
                    items: job.installItems,
                    archiveDirs: job.archiveDirs,
                    archiveFiles: job.archiveFiles
                  })
                )
              } catch (installErr) {
                await this.removeRemoteFile(ssh, remoteTmp).catch(() => {})
                throw installErr
              }
              await this.finalizeAside(ssh, job.target, ctx.label)
            }

            for (const plan of backendPlans) {
              this.ensureNotAborted()
              const b = plan.backend
              const ctx = buildBackupContextForBackend(b, plan.rootFiles)
              const backupId = await this.runPreDeployBackup(ssh, ctx)
              rememberBackup(ctx, backupId)
              if (backupId) {
                await this.maybeLegacyCleanup(
                  ssh,
                  plan.target,
                  ctx.label,
                  legacyWhitelistForBackend(b.sourceFolder, plan.rootFiles),
                  true
                )
              }

              plan.depsChangedBeforeSwap = await this.measureBackendDepsChanged(ssh, b)
              await this.enforceInstallDepsBeforeSwap(ssh, b, plan.depsChangedBeforeSwap)
              this.logInstallDepsWarn(b, plan.depsChangedBeforeSwap)

              const remoteTmp = `/tmp/deployhub_${randomBytes(16).toString('hex')}.tgz`
              const kb = Math.floor(statSync(plan.localArchive).size / 1024)
              this.log(`↑ Uploading ${plan.label} (${kb} KB)`)
              try {
                await this.sftpUpload(ssh, plan.localArchive, remoteTmp)
              } catch (uploadErr) {
                await this.removeRemoteFile(ssh, remoteTmp).catch(() => {})
                throw uploadErr
              }
              const autoDeps =
                effectiveInstallDepsMode(b.installDeps) === 'auto' && plan.depsChangedBeforeSwap
              if (autoDeps) {
                this.log('Installing backend dependencies (this can take a few minutes)…')
              }
              this.log(`⚙ Installing ${plan.label}`)
              const installScript = buildBackendInstallScript({
                target: plan.target,
                sourceFolder: b.sourceFolder,
                rootFiles: plan.rootFiles,
                tmpArchive: remoteTmp,
                installDepsAuto: autoDeps,
                hasLockFile: plan.hasLockFile,
                depsUnchanged: !plan.depsChangedBeforeSwap
              })
              try {
                plan.installPlan = await this.runInstallScript(ssh, installScript)
              } catch (installErr) {
                await this.removeRemoteFile(ssh, remoteTmp).catch(() => {})
                const msg = (installErr as Error).message
                if (isDependenciesLiveUntouched(msg) || msg.includes('live version untouched')) {
                  throw new Error(`Dependencies install failed for '${b.local}': live version untouched.`)
                }
                throw installErr
              }
            }

            for (const plan of backendPlans) {
              this.ensureNotAborted()
              const b = plan.backend
              const backendDir = plan.target
              const rootFiles = plan.rootFiles
              const beforeList = await this.fetchPm2List(ssh)
              if (findPm2ProcessesByName(beforeList, b.pm2).length) {
                this.log(
                  `Health baseline: ${findPm2ProcessesByName(beforeList, b.pm2).length} pm2 instance(s) for ${b.pm2}.`
                )
              }
              this.log(`↻ pm2 restart ${b.pm2} (in ${backendDir})`)
              const restartScript = buildRestartScript({ backendRoot: backendDir, pm2Name: b.pm2 })
              const output = await this.execRemote(ssh, restartScript)
              for (const line of output.split('\n')) {
                const clean = stripAnsi(line).replace(/\r$/, '')
                if (clean.trim().length > 0) this.log(clean)
              }
              await this.verifyBackendHealth(ssh, b, rootFiles, beforeList, plan.installPlan)
              await this.finalizeAside(ssh, backendDir, plan.label)
            }

            if (anyVerifiedBackup && this.services?.pruneTargetBackups) {
              for (const [targetId, keepId] of verifiedBackupByTarget) {
                await this.services.pruneTargetBackups(targetId, keepId)
              }
            }

            ssh.end()
            resolve()
          } catch (e) {
            ssh.end()
            reject(e)
          }
        })

        ssh.on('error', reject)
        ssh.connect(connectConfig)
      })
    } finally {
      for (const f of this.tempFiles) {
        try {
          unlinkSync(f)
        } catch {
          /* ignore */
        }
      }
      this.tempFiles.length = 0
    }
  }

  private async removeRemoteFile(ssh: Client, remotePath: string): Promise<void> {
    await this.execRemote(ssh, 'rm -f ' + this.q(remotePath))
  }

  private sftpUpload(ssh: Client, localPath: string, remotePath: string): Promise<void> {
    if (this.abortSignal?.aborted) {
      return Promise.reject(new Error('Deploy cancelled by user.'))
    }
    return new Promise((resolve, reject) => {
      let settled = false
      const finish = (fn: () => void) => {
        if (settled) return
        settled = true
        this.abortSignal?.removeEventListener('abort', onAbort)
        fn()
      }
      const onAbort = () => {
        try {
          rs?.destroy()
        } catch {
          /* ignore */
        }
        try {
          ws?.destroy()
        } catch {
          /* ignore */
        }
        finish(() => reject(new Error('Deploy cancelled by user.')))
      }
      let rs: ReturnType<typeof createReadStream> | undefined
      let ws: NodeJS.WritableStream | undefined
      this.abortSignal?.addEventListener('abort', onAbort, { once: true })
      ssh.sftp((err, sftp) => {
        if (err) return finish(() => reject(err))
        rs = createReadStream(localPath)
        ws = sftp.createWriteStream(remotePath, { mode: 0o600 })
        ws.on('close', () => finish(() => resolve()))
        ws.on('error', (e) => finish(() => reject(e)))
        rs.on('error', (e) => finish(() => reject(e)))
        rs.pipe(ws)
      })
    })
  }

  async streamLogs(abort: AbortSignal): Promise<void> {
    this.log(`▶ Connecting to ${this.cfg.host} for logs…`)
    const connectConfig = await this.makeConnectConfig()

    await new Promise<void>((resolve, reject) => {
      const ssh = this.connect()

      ssh.on('ready', () => {
        ssh.shell({ rows: 50, cols: 200, term: 'deployhub' }, async (err, stream) => {
          if (err) return reject(err)

          const names = [...new Set(this.cfg.backends.map((b) => b.pm2))]
          const target = names.length === 1 ? this.q(names[0]) : ''
          this.log(
            `— live logs: ${names.length === 1 ? names[0] : 'all pm2 apps'} (press Stop to end) —`
          )
          const pm2Cmd = target.length > 0 ? `pm2 logs ${target}` : 'pm2 logs'
          stream.write(`${pm2Cmd}\n`)

          let partial = ''

          const onData = (data: Buffer) => {
            partial += data.toString('utf8')
            let idx: number
            while ((idx = partial.indexOf('\n')) >= 0) {
              const line = stripAnsi(partial.slice(0, idx)).replace(/\r$/, '')
              if (line.trim().length > 0) this.log(line)
              partial = partial.slice(idx + 1)
            }
          }

          stream.on('data', onData)

          const done = () => {
            try {
              stream.write('\u0003')
            } catch {
              /* ignore */
            }
            this.log('— logs stopped —')
            ssh.end()
            resolve()
          }

          if (abort.aborted) {
            done()
            return
          }

          const onAbort = () => done()
          abort.addEventListener('abort', onAbort, { once: true })

          stream.on('close', () => {
            abort.removeEventListener('abort', onAbort)
            done()
          })
        })
      })

      ssh.on('error', reject)
      ssh.connect(connectConfig)
    })
  }
}