import type { Client } from 'ssh2'
import { describe, expect, it, vi } from 'vitest'
import type { BackendItem, DeployConfig } from './types'
import { DeployEngine } from './deployEngine'

const fakeSsh = {} as Client

function minimalEngine(): DeployEngine {
  const cfg: DeployConfig = {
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
    ]
  }
  return new DeployEngine(
    process.cwd(),
    cfg,
    { keyPath: __filename, defaultUser: 'deploy', knownHosts: {} },
    '',
    () => {}
  )
}

describe('DeployEngine.rollbackBackendWithReport', () => {
  it('reports node_modules when restore script restores it', async () => {
    const engine = minimalEngine()
    const execSpy = vi.spyOn(engine as never as { execRemoteWithCode: () => Promise<unknown> }, 'execRemoteWithCode')
      .mockResolvedValueOnce({
        code: 0,
        stderr: 'RESTORED:src\nRESTORED:node_modules\n',
        stdout: ''
      })
      .mockResolvedValueOnce({ code: 0, stderr: '', stdout: 'pm2 ok' })

    const b: BackendItem = {
      local: 'api',
      remotePath: '/var/www/app/api',
      pm2: 'api',
      sourceFolder: 'src'
    }
    const report = await (
      engine as unknown as {
        rollbackBackendWithReport: (
          ssh: Client,
          b: BackendItem,
          rootFiles: readonly string[]
        ) => Promise<string>
      }
    ).rollbackBackendWithReport(fakeSsh, b, ['package.json'])

    expect(report).toContain('node_modules')
    expect(execSpy).toHaveBeenCalledTimes(2)
    execSpy.mockRestore()
  })

  it('rollback script uses aside plan when provided', async () => {
    const engine = minimalEngine()
    const execSpy = vi.spyOn(engine as never as { execRemoteWithCode: () => Promise<unknown> }, 'execRemoteWithCode')
      .mockResolvedValueOnce({
        code: 0,
        stderr: 'RESTORED:src\n',
        stdout: ''
      })
      .mockResolvedValueOnce({ code: 0, stderr: '', stdout: '' })

    const report = await (
      engine as unknown as {
        rollbackBackendWithReport: (
          ssh: Client,
          b: BackendItem,
          rootFiles: readonly string[],
          plan?: readonly { item: string; had: 0 | 1; kind: 'dir' | 'file' }[]
        ) => Promise<string>
      }
    ).rollbackBackendWithReport(
      fakeSsh,
      {
        local: 'api',
        remotePath: '/var/www/app/api',
        pm2: 'api',
        sourceFolder: 'src'
      },
      ['package.json'],
      [{ item: 'src', had: 1, kind: 'dir' }]
    )

    expect(report).toContain('src')
    const firstCall = execSpy.mock.calls[0] as unknown as [unknown, string] | undefined
    expect(firstCall?.[1] ?? '').toContain('PLAN_ITEMS')
    execSpy.mockRestore()
  })

  it('reports nothing to roll back when restore exits 3', async () => {
    const engine = minimalEngine()
    vi.spyOn(engine as never as { execRemoteWithCode: () => Promise<unknown> }, 'execRemoteWithCode')
      .mockResolvedValueOnce({
        code: 3,
        stderr: 'no previous version to restore\n',
        stdout: ''
      })
      .mockResolvedValueOnce({ code: 0, stderr: '', stdout: '' })

    const report = await (
      engine as unknown as {
        rollbackBackendWithReport: (
          ssh: Client,
          b: BackendItem,
          rootFiles: readonly string[]
        ) => Promise<string>
      }
    ).rollbackBackendWithReport(
      fakeSsh,
      {
        local: 'api',
        remotePath: '/var/www/app/api',
        pm2: 'api',
        sourceFolder: 'src'
      },
      ['package.json']
    )

    expect(report).toContain('no server aside to roll back')
    vi.restoreAllMocks()
  })
})