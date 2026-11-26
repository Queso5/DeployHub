import { EventEmitter } from 'events'
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { Client } from 'ssh2'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeployEngine } from './deployEngine'
import { deployFailedStageFromError } from './deployStage'
import type { DeployConfig } from './types'
import type { DeployRunServices } from './deployRunServices'
import { buildRemoteExistingItemsProbe } from './remoteExistingItems'
import { buildFinalizeScript } from './deployRemoteScripts'
import { legacyWhitelistForBackend } from './legacyServerCleanup'

const PM2_ONLINE = '[{"name":"api","pm2_env":{"status":"online","restart_time":1,"pm_uptime":9999999999999}}]'
const PM2_DEAD = '[{"name":"api","pm2_env":{"status":"errored","restart_time":99,"pm_uptime":1}}]'

function isMutatingRemoteScript(script: string): boolean {
  const body = script.replace(/bash -lc '[^']*'/g, '')
  if (/\brm\s+-rf\s+"?\$B/.test(body)) return true
  if (/\bmv\s+"?\$B/.test(body)) return true
  if (/tar\s+-xz/.test(body)) return true
  if (/\brm\s+-f\s+'\/tmp\/deployhub_/.test(body)) return true
  return false
}

function isReadOnlyRemoteScript(script: string): boolean {
  return !isMutatingRemoteScript(script)
}

function makeBackendProjectDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'deployhub-flow-'))
  const api = join(dir, 'api')
  mkdirSync(join(api, 'src'), { recursive: true })
  writeFileSync(join(api, 'package.json'), '{}')
  writeFileSync(join(api, 'package-lock.json'), '{}')
  writeFileSync(join(api, 'server.js'), '//')
  writeFileSync(join(api, 'src', 'index.js'), '//')
  return dir
}

function engineWithServices(
  projectDir: string,
  services: DeployRunServices,
  cfg?: Partial<DeployConfig>
): DeployEngine {
  const base: DeployConfig = {
    host: '127.0.0.1',
    port: 22,
    frontends: [],
    backends: [
      {
        local: 'api',
        remotePath: '/var/www/app/api',
        pm2: 'api',
        sourceFolder: 'src',
        health: { enabled: true, waitSeconds: 0 }
      }
    ],
    ...cfg
  }
  return new DeployEngine(
    projectDir,
    base,
    { keyPath: __filename, defaultUser: 'deploy', knownHosts: {} },
    '',
    () => {},
    null,
    services
  )
}

function installMockSshSession(engine: DeployEngine, opts?: { failHealthAfterRestart?: boolean }): { scripts: string[] } {
  const scripts: string[] = []
  let pm2JlistCalls = 0
  vi.spyOn(engine as never as { makeConnectConfig: () => Promise<unknown> }, 'makeConnectConfig').mockResolvedValue(
    {}
  )
  vi.spyOn(engine as never as { connect: () => Client }, 'connect').mockImplementation(() => {
    const bus = new EventEmitter() as EventEmitter & { connect: () => void; end: () => void }
    bus.connect = () => {
      queueMicrotask(() => bus.emit('ready'))
    }
    bus.end = vi.fn()
    return bus as unknown as Client
  })
  vi.spyOn(engine as never as { sftpUpload: () => Promise<void> }, 'sftpUpload').mockResolvedValue(undefined)
  vi.spyOn(
    engine as never as { execRemoteWithCode: (ssh: Client, script: string) => Promise<unknown> },
    'execRemoteWithCode'
  ).mockImplementation(async (_ssh, script) => {
    scripts.push(script)
    if (script.includes('pm2 jlist')) {
      pm2JlistCalls += 1
      if (opts?.failHealthAfterRestart && pm2JlistCalls >= 2) {
        return { code: 0, stdout: PM2_DEAD, stderr: '' }
      }
      return { code: 0, stdout: PM2_ONLINE, stderr: '' }
    }
    if (script.includes('pm2 restart')) {
      return { code: 0, stdout: 'ok', stderr: '' }
    }
    if (script.includes('ASIDE="$B/.deployhub-prev"') && script.includes('SWAP_STARTED=1')) {
      return {
        code: 0,
        stdout: 'PLAN:src:1:d\nPLAN:package.json:1:f\nPLAN:package-lock.json:1:f\nPLAN:server.js:1:f\n',
        stderr: 'ASIDE_READY:/var/www/app/api/.deployhub-prev'
      }
    }
    const fin = buildFinalizeScript('/var/www/app/api')
    if (script.includes('br=$(cd "$B"') && script.includes('rm -rf "$ASIDE"')) {
      return { code: 0, stdout: '', stderr: '' }
    }
    if (script.includes('PLAN_ITEMS=') && script.includes('run_rollback_plan')) {
      return { code: 0, stdout: '', stderr: 'RESTORED:src\n' }
    }
    if (script.includes('remote dep') || script.includes('DEP_PROBE')) {
      return { code: 0, stdout: 'REMOTE_DEPS_UNCHANGED\n', stderr: '' }
    }
    return { code: 0, stdout: '', stderr: '' }
  })
  vi.spyOn(engine as never as { execRemote: () => Promise<string> }, 'execRemote').mockImplementation(
    async (ssh, script) => {
      const r = await (
        engine as unknown as {
          execRemoteWithCode: (s: Client, sc: string) => Promise<{ stdout: string }>
        }
      ).execRemoteWithCode(ssh, script)
      return r.stdout
    }
  )
  vi.spyOn(engine as never as { measureBackendDepsChanged: () => Promise<boolean> }, 'measureBackendDepsChanged')
    .mockResolvedValue(false)
  return { scripts }
}

describe('DeployEngine deploy services wiring', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('cancels deploy when backup fails and user chooses cancel', async () => {
    const services: DeployRunServices = {
      projectId: 'p1',
      backupEnabled: true,
      backupKeep: 3,
      ensureBackupRoot: async () => '/tmp/backups',
      runTargetBackup: async () => ({ status: 'failed', error: 'disk full' }),
      onBackupFailure: async () => 'cancel'
    }
    const engine = engineWithServices(makeBackendProjectDir(), services)
    const pre = engine as unknown as {
      runPreDeployBackup: (
        ssh: Client,
        ctx: { label: string; targetId: string; remoteRoot: string; kind: 'backend'; plannedItems: string[] }
      ) => Promise<string | null>
    }
    await expect(
      pre.runPreDeployBackup({} as Client, {
        targetId: 'backend:api',
        label: 'backend api',
        remoteRoot: '/var/www/app/api',
        kind: 'backend',
        plannedItems: ['src']
      })
    ).rejects.toThrow(/cancelled after backup failure/)
  })

  it('continues when backup fails and user chooses continue', async () => {
    const services: DeployRunServices = {
      projectId: 'p1',
      backupEnabled: true,
      backupKeep: 3,
      ensureBackupRoot: async () => '/tmp/backups',
      runTargetBackup: async () => ({ status: 'failed', error: 'disk full' }),
      onBackupFailure: async () => 'continue'
    }
    const engine = engineWithServices(makeBackendProjectDir(), services)
    const pre = engine as unknown as {
      runPreDeployBackup: (
        ssh: Client,
        ctx: { label: string; targetId: string; remoteRoot: string; kind: 'backend'; plannedItems: string[] }
      ) => Promise<string | null>
    }
    const id = await pre.runPreDeployBackup({} as Client, {
      targetId: 'backend:api',
      label: 'backend api',
      remoteRoot: '/var/www/app/api',
      kind: 'backend',
      plannedItems: ['src']
    })
    expect(id).toBeNull()
  })

  it('health rollback uses install plan in restore script', async () => {
    const engine = engineWithServices(makeBackendProjectDir(), { projectId: 'p1', backupEnabled: false, backupKeep: 3 })
    const execSpy = vi
      .spyOn(engine as never as { execRemoteWithCode: () => Promise<unknown> }, 'execRemoteWithCode')
      .mockResolvedValueOnce({ code: 0, stderr: 'RESTORED:src\n', stdout: '' })
      .mockResolvedValueOnce({ code: 0, stderr: '', stdout: '' })

    const report = await (
      engine as unknown as {
        rollbackBackendWithReport: (
          ssh: Client,
          b: { local: string; remotePath: string; pm2: string; sourceFolder: string },
          rootFiles: readonly string[],
          plan: { item: string; had: 0 | 1; kind: 'dir' | 'file' }[]
        ) => Promise<string>
      }
    ).rollbackBackendWithReport(
      {} as Client,
      { local: 'api', remotePath: '/var/www/app/api', pm2: 'api', sourceFolder: 'src' },
      ['package.json'],
      [{ item: 'src', had: 1, kind: 'dir' }]
    )

    expect(report).toContain('src')
    const first = execSpy.mock.calls[0]
    expect(first).toBeDefined()
    const script = (first as unknown as [unknown, string])[1]
    expect(script).toContain("PLAN_ITEMS=('src')")
  })

  it('backup Cancel leaves server untouched (only read-only remote commands)', async () => {
    const scripts: string[] = []
    const probe = buildRemoteExistingItemsProbe('/var/www/app/api', ['src', 'package.json'])
    const services: DeployRunServices = {
      projectId: 'p1',
      backupEnabled: true,
      backupKeep: 3,
      ensureBackupRoot: async () => '/tmp/backups',
      runTargetBackup: async (_ssh, exec) => {
        await exec.execCapture(probe)
        return { status: 'failed', error: 'disk full' }
      },
      onBackupFailure: async () => 'cancel'
    }
    const engine = engineWithServices(makeBackendProjectDir(), services)
    const { scripts: remoteScripts } = installMockSshSession(engine)
    const execSpy = vi.spyOn(
      engine as never as { execRemoteWithCode: () => Promise<unknown> },
      'execRemoteWithCode'
    )
    execSpy.mockImplementation(async (_ssh, script) => {
      remoteScripts.push(script)
      scripts.push(script)
      return { code: 0, stdout: 'EXIST:src\n', stderr: '' }
    })
    vi.spyOn(engine as never as { sftpUpload: () => Promise<void> }, 'sftpUpload').mockResolvedValue(undefined)

    await expect(engine.uploadAndRestart()).rejects.toThrow(/cancelled after backup failure/)
    expect(scripts.every(isReadOnlyRemoteScript)).toBe(true)
    expect(scripts.some((s) => s.includes('EXIST:'))).toBe(true)
  })

  it('staged-deps failure does not call pm2 restart', async () => {
    const services: DeployRunServices = {
      projectId: 'p1',
      backupEnabled: false,
      backupKeep: 3
    }
    const engine = engineWithServices(makeBackendProjectDir(), services)
    const { scripts } = installMockSshSession(engine)
    vi.spyOn(engine as never as { runInstallScript: () => Promise<unknown> }, 'runInstallScript').mockRejectedValue(
      new Error('Remote command failed (exit 1): dependency install failed; live version untouched')
    )

    await expect(engine.uploadAndRestart()).rejects.toThrow(/live version untouched/)
    expect(scripts.some((s) => s.includes('pm2 restart'))).toBe(false)
    expect(deployFailedStageFromError('Dependencies install failed for api: live version untouched.')).toBe(
      'Dependencies'
    )
  })

  it('health-check failure rolls back and restarts pm2 but does not prune local backups', async () => {
    const prune = vi.fn()
    const services: DeployRunServices = {
      projectId: 'p1',
      backupEnabled: false,
      backupKeep: 3,
      pruneTargetBackups: prune
    }
    const engine = engineWithServices(makeBackendProjectDir(), services)
    const { scripts } = installMockSshSession(engine, { failHealthAfterRestart: true })

    await expect(engine.uploadAndRestart()).rejects.toThrow(/Health check failed/)
    const joined = scripts.join('\n')
    expect(joined).toMatch(/PLAN_ITEMS|RESTORED:src|rollback/)
    expect(scripts.filter((s) => s.includes('pm2 restart')).length).toBeGreaterThanOrEqual(1)
    expect(prune).not.toHaveBeenCalled()
  })

  it('successful deploy finalizes after health check then prunes once', async () => {
    const prune = vi.fn()
    const services: DeployRunServices = {
      projectId: 'p1',
      backupEnabled: true,
      backupKeep: 3,
      ensureBackupRoot: async () => '/tmp/backups',
      runTargetBackup: async () => ({ status: 'verified', backupId: '20260101-120000' }),
      pruneTargetBackups: prune
    }
    const engine = engineWithServices(makeBackendProjectDir(), services)
    const { scripts } = installMockSshSession(engine)

    await engine.uploadAndRestart()

    const finalizeIdx = scripts.findIndex((s) => s.includes('br=$(cd "$B"') && s.includes('rm -rf "$ASIDE"'))
    const restartIdx = scripts.findIndex((s) => s.includes("pm2 restart 'api'"))
    expect(finalizeIdx).toBeGreaterThan(restartIdx)
    expect(prune).toHaveBeenCalledTimes(1)
    expect(prune).toHaveBeenCalledWith('backend:api', '20260101-120000')
  })

  it('legacy .old cleanup runs only after verified backup and deletes only whitelisted names', async () => {
    const onLegacy = vi.fn().mockResolvedValue('delete' as const)
    const services: DeployRunServices = {
      projectId: 'p1',
      backupEnabled: true,
      backupKeep: 3,
      onLegacyCleanup: onLegacy
    }
    const engine = engineWithServices(makeBackendProjectDir(), services)
    const execSpy = vi.spyOn(engine as never as { execRemoteWithCode: () => Promise<unknown> }, 'execRemoteWithCode')

    const maybe = engine as unknown as {
      maybeLegacyCleanup: (
        ssh: Client,
        target: string,
        label: string,
        whitelist: readonly string[],
        hadVerified: boolean
      ) => Promise<void>
    }

    await maybe.maybeLegacyCleanup({} as Client, '/var/www/app/api', 'backend api', legacyWhitelistForBackend('src', ['package.json']), false)
    expect(onLegacy).not.toHaveBeenCalled()
    expect(execSpy).not.toHaveBeenCalled()

    execSpy.mockResolvedValueOnce({
      code: 0,
      stdout: 'LEGACY:src.old:100\nLEGACY:.deployhub-last-swap:1\n',
      stderr: ''
    })
    execSpy.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' })

    await maybe.maybeLegacyCleanup(
      {} as Client,
      '/var/www/app/api',
      'backend api',
      legacyWhitelistForBackend('src', ['package.json', 'package-lock.json', 'server.js']),
      true
    )
    expect(onLegacy).toHaveBeenCalledOnce()
    const deleteScript = String(execSpy.mock.calls[1]?.[1] ?? '')
    expect(deleteScript).toContain('src.old')
    expect(deleteScript).toContain('.deployhub-last-swap')
    expect(deleteScript).not.toMatch(/rm\s+-rf\s+'\$B\/\*/)
    expect(deleteScript).not.toContain('uploads')
  })
})