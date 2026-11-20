import { createHash } from 'crypto'
import { createReadStream, existsSync, unlinkSync, readFileSync, statSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { randomBytes } from 'crypto'
import { Client, type ConnectConfig } from 'ssh2'
import type { DeployConfig, BackendItem } from './types'
import { runNpmBuild, runProcess } from './processRunner'
import { stripAnsi } from './ansi'
import { loadPrivateKeyForSsh2 } from './ppkKey'
import { createHostVerifier } from './hostVerifier'

export interface DeployConnectionSettings {
  keyPath: string
  defaultUser: string
  knownHosts: Record<string, string>
  onKnownHostsChanged?: (hosts: Record<string, string>) => void
}

type Job = { label: string; localArchive: string; script: (tmp: string) => string }

export class DeployEngine {
  private readonly tempFiles: string[] = []

  constructor(
    private readonly projectDir: string,
    private readonly cfg: DeployConfig,
    private readonly settings: DeployConnectionSettings,
    private readonly passphrase: string,
    private readonly log: (line: string) => void,
    private readonly nodeBinPath?: string | null
  ) {}

  validate(): void {
    if (!this.cfg.host?.trim()) throw new Error('deploy.config.json: "host" is empty.')

    const root = this.cfg.remoteRoot.replace(/\/+$/, '')
    const slashCount = (root.match(/\//g) || []).length
    if (!root.startsWith('/') || slashCount < 2) {
      throw new Error(
        '"remoteRoot" must be an absolute path at least two levels deep, e.g. /var/www/myapp.'
      )
    }

    if (this.cfg.frontends.length === 0 && this.cfg.backends.length === 0) {
      throw new Error('Config has no frontends or backends.')
    }

    for (const name of [
      ...this.cfg.frontends.map((f) => f.remote),
      ...this.cfg.backends.map((b) => b.remote)
    ]) {
      if (!name?.trim() || name.includes('..')) {
        throw new Error(`Invalid remote folder name: '${name}'.`)
      }
    }

    for (const b of this.cfg.backends) {
      if (!b.pm2?.trim()) throw new Error(`Backend '${b.local}' has no "pm2" name.`)
    }

    if (!existsSync(this.settings.keyPath)) {
      throw new Error('Private key file not found. Set it on this project in Settings.')
    }
  }

  private q(s: string): string {
    return "'" + s.replace(/'/g, "'\\''") + "'"
  }

  private remotePath(name: string): string {
    return this.cfg.remoteRoot.replace(/\/+$/, '') + '/' + name.replace(/^\/+/, '')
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

  private execRemote(ssh: Client, script: string): Promise<string> {
    const init = this.cfg.shellInit?.trim() ? this.cfg.shellInit + '\n' : ''
    const cmd = `bash -lc ${this.q(init + script)}`
    return new Promise((resolve, reject) => {
      ssh.exec(cmd, (err, stream) => {
        if (err) return reject(err)
        let stdout = ''
        let stderr = ''
        stream.on('data', (d: Buffer) => {
          stdout += d.toString('utf8')
        })
        stream.stderr.on('data', (d: Buffer) => {
          stderr += d.toString('utf8')
        })
        stream.on('close', (code: number) => {
          if (code !== 0) {
            reject(
              new Error(`Remote command failed (exit ${code}): ${stderr} ${stdout}`.trim())
            )
          } else resolve(stdout)
        })
      })
    })
  }

  async buildFrontends(): Promise<void> {
    for (const f of this.cfg.frontends) {
      const dir = join(this.projectDir, f.local)
      if (!existsSync(dir)) throw new Error(`Frontend folder not found: ${dir}`)

      this.log(`▶ Building ${f.local}: ${f.build}`)
      const { code } = await runNpmBuild(f.build, dir, this.log, this.nodeBinPath)
      if (code !== 0) throw new Error(`Build failed in ${f.local}. Nothing was uploaded.`)

      if (!existsSync(join(dir, f.distFolder))) {
        throw new Error(`Build finished but '${f.distFolder}' was not created in ${f.local}.`)
      }
    }
  }

  private async packAsync(baseDir: string, item: string): Promise<string> {
    const archive = join(tmpdir(), `deployhub_${randomBytes(16).toString('hex')}.tgz`)
    const { code, output } = await runProcess(
      'tar',
      ['-czf', archive, '-C', baseDir, item],
      baseDir
    )
    if (code !== 0) throw new Error('Packing failed: ' + output.trim())
    this.tempFiles.push(archive)
    return archive
  }

  private frontendScript(target: string, tmp: string): string {
    return [
      'set -e',
      'T=' + this.q(target),
      'TMP=' + this.q(tmp),
      '[ -n "$T" ] && [ "$T" != "/" ]',
      'N=$(mktemp -d)',
      'tar -xzf "$TMP" -C "$N"',
      'mkdir -p "$T"',
      'find "$T" -mindepth 1 -maxdepth 1 -exec rm -rf {} +',
      'cp -a "$N"/. "$T"/',
      'rm -rf "$N" "$TMP"'
    ].join('\n')
  }

  private backendScript(target: string, src: string, tmp: string): string {
    return [
      'set -e',
      'B=' + this.q(target),
      'S=' + this.q(src),
      'TMP=' + this.q(tmp),
      'N=$(mktemp -d)',
      'tar -xzf "$TMP" -C "$N"',
      `[ -d "$N/$S" ] || { echo "archive is missing $S"; exit 1; }`,
      `rm -rf "$B/$S.old"`,
      `if [ -d "$B/$S" ]; then mv "$B/$S" "$B/$S.old"; fi`,
      `mv "$N/$S" "$B/$S"`,
      'rm -rf "$N" "$TMP"'
    ].join('\n')
  }

  private async checkPackageJson(ssh: Client, b: BackendItem): Promise<void> {
    const localFile = join(this.projectDir, b.local, 'package.json')
    if (!existsSync(localFile)) return

    const text = readFileSync(localFile, 'utf8').replace(/\r\n/g, '\n')
    const localHash = createHash('sha256').update(text, 'utf8').digest('hex').toLowerCase()

    const remoteFile = this.q(this.remotePath(b.remote) + '/package.json')
    const script = `f=${remoteFile}; if [ -f "$f" ]; then tr -d '\\r' < "$f" | sha256sum | cut -d' ' -f1; fi`
    const remoteHash = (await this.execRemote(ssh, script)).trim()

    if (remoteHash.length > 0 && remoteHash !== localHash) {
      this.log(
        `⚠ ${b.local}: package.json differs from the server's. If you added dependencies, run 'npm install' on the server.`
      )
    }
  }

  async uploadAndRestart(): Promise<void> {
    try {
      const jobs: Job[] = []

      for (const f of this.cfg.frontends) {
        this.log(`▶ Packing ${f.local}/${f.distFolder}`)
        const archive = await this.packAsync(join(this.projectDir, f.local, f.distFolder), '.')
        const target = this.remotePath(f.remote)
        jobs.push({
          label: `frontend ${f.local} → ${target}`,
          localArchive: archive,
          script: (tmp) => this.frontendScript(target, tmp)
        })
      }

      for (const b of this.cfg.backends) {
        const srcDir = join(this.projectDir, b.local, b.sourceFolder)
        if (!existsSync(srcDir)) throw new Error(`Backend source not found: ${srcDir}`)
        this.log(`▶ Packing ${b.local}/${b.sourceFolder}`)
        const archive = await this.packAsync(join(this.projectDir, b.local), b.sourceFolder)
        const target = this.remotePath(b.remote)
        jobs.push({
          label: `backend ${b.local} → ${target}`,
          localArchive: archive,
          script: (tmp) => this.backendScript(target, b.sourceFolder, tmp)
        })
      }

      this.log(`▶ Connecting to ${this.cfg.host}…`)
      const connectConfig = await this.makeConnectConfig()

      await new Promise<void>((resolve, reject) => {
        const ssh = this.connect()

        ssh.on('ready', async () => {
          try {
            this.log('Connected.')

            for (const job of jobs) {
              const remoteTmp = `/tmp/deployhub_${randomBytes(16).toString('hex')}.tgz`
              const kb = Math.floor(statSync(job.localArchive).size / 1024)
              this.log(`↑ Uploading ${job.label} (${kb} KB)`)
              await this.sftpUpload(ssh, job.localArchive, remoteTmp)
              this.log(`⚙ Installing ${job.label}`)
              await this.execRemote(ssh, job.script(remoteTmp))
            }

            for (const b of this.cfg.backends) {
              await this.checkPackageJson(ssh, b)
              this.log(`↻ pm2 restart ${b.pm2}`)
              const output = await this.execRemote(ssh, 'pm2 restart ' + this.q(b.pm2))
              for (const line of output.split('\n')) {
                const clean = stripAnsi(line).replace(/\r$/, '')
                if (clean.trim().length > 0) this.log(clean)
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

  private sftpUpload(ssh: Client, localPath: string, remotePath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      ssh.sftp((err, sftp) => {
        if (err) return reject(err)
        const rs = createReadStream(localPath)
        const ws = sftp.createWriteStream(remotePath)
        ws.on('close', () => resolve())
        ws.on('error', reject)
        rs.on('error', reject)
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
          stream.write(`pm2 logs ${target} --lines 30\n`)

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