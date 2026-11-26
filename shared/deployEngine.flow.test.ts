import type { Client } from 'ssh2'
import { describe, expect, it, vi } from 'vitest'
import { DeployEngine } from './deployEngine'
import type { DeployConfig } from './types'
import type { DeployRunServices } from './deployRunServices'

const fakeSsh = {} as Client

function engineWithServices(services: DeployRunServices, cfg?: Partial<DeployConfig>): DeployEngine {
  const base: DeployConfig = {
    host: '127.0.0.1',
    port: 22,
    frontends: [],
    backends: [
      {
        local: 'api',
        remotePath: '/var/www/app/api',
        pm2: 'api',
        sourceFolder: 'src'
      }
    ],
    ...cfg
  }
  return new DeployEngine(
    process.cwd(),
    base,
    { keyPath: __filename, defaultUser: 'deploy', knownHosts: {} },
    '',
    () => {},
    null,
    services
  )
}

describe('DeployEngine deploy services wiring', () => {
  it('cancels deploy when backup fails and user chooses cancel', async () => {
    const services: DeployRunServices = {
      projectId: 'p1',
      backupEnabled: true,
      backupKeep: 3,
      ensureBackupRoot: async () => '/tmp/backups',
      runTargetBackup: async () => ({ status: 'failed', error: 'disk full' }),
      onBackupFailure: async () => 'cancel'
    }
    const engine = engineWithServices(services)
    const pre = engine as unknown as {
      runPreDeployBackup: (ssh: Client, ctx: { label: string; targetId: string; remoteRoot: string; kind: 'backend'; plannedItems: string[] }) => Promise<string | null>
    }
    await expect(
      pre.runPreDeployBackup(fakeSsh, {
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
    const engine = engineWithServices(services)
    const pre = engine as unknown as {
      runPreDeployBackup: (ssh: Client, ctx: { label: string; targetId: string; remoteRoot: string; kind: 'backend'; plannedItems: string[] }) => Promise<string | null>
    }
    const id = await pre.runPreDeployBackup(fakeSsh, {
      targetId: 'backend:api',
      label: 'backend api',
      remoteRoot: '/var/www/app/api',
      kind: 'backend',
      plannedItems: ['src']
    })
    expect(id).toBeNull()
  })

  it('health rollback uses install plan in restore script', async () => {
    const engine = engineWithServices({ projectId: 'p1', backupEnabled: false, backupKeep: 3 })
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
      fakeSsh,
      { local: 'api', remotePath: '/var/www/app/api', pm2: 'api', sourceFolder: 'src' },
      ['package.json'],
      [{ item: 'src', had: 1, kind: 'dir' }]
    )

    expect(report).toContain('src')
    const first = execSpy.mock.calls[0]
    expect(first).toBeDefined()
    const script = (first as unknown as [unknown, string])[1]
    expect(script).toContain("PLAN_ITEMS=('src')")
    execSpy.mockRestore()
  })
})