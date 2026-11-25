import { mkdtempSync, writeFileSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { describe, expect, it } from 'vitest'
import {
  depsManifestChanged,
  effectiveInstallDepsMode,
  localBackendDepHashes,
  parseInstallDepsMode,
  parseRemoteDepProbe
} from './backendDeps'
import { parseDeployConfigJson } from './types'

describe('installDeps config', () => {
  it('defaults missing field to warn at runtime', () => {
    expect(effectiveInstallDepsMode(undefined)).toBe('warn')
  })

  it('rejects invalid installDeps in deploy config', () => {
    const json = JSON.stringify({
      host: '1.2.3.4',
      port: 22,
      frontends: [],
      backends: [{ local: 'api', remotePath: '/var/www/x/y', pm2: 'api', installDeps: 'maybe' }]
    })
    expect(() => parseDeployConfigJson(json)).toThrow(/installDeps/)
  })

  it('accepts auto', () => {
    const cfg = parseDeployConfigJson(
      JSON.stringify({
        host: '1.2.3.4',
        port: 22,
        frontends: [],
        backends: [{ local: 'api', remotePath: '/var/www/x/y', pm2: 'api', installDeps: 'auto' }]
      })
    )
    expect(cfg.backends[0]?.installDeps).toBe('auto')
  })
})

describe('depsManifestChanged', () => {
  it('detects package.json hash change', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deployhub-deps-'))
    writeFileSync(join(dir, 'package.json'), '{"name":"a"}\n')
    const local = localBackendDepHashes(dir)
    const changed = depsManifestChanged(local, {
      packageJson: 'deadbeef',
      packageLock: '',
      hasNodeModules: true
    })
    expect(changed).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it('treats missing node_modules as changed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deployhub-deps2-'))
    writeFileSync(join(dir, 'package.json'), '{}')
    const local = localBackendDepHashes(dir)
    expect(
      depsManifestChanged(local, { packageJson: local.packageJson ?? '', packageLock: '', hasNodeModules: false })
    ).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('parseInstallDepsMode', () => {
  it('throws on unknown mode', () => {
    expect(() => parseInstallDepsMode('nope', 'x')).toThrow()
  })
})

describe('parseRemoteDepProbe', () => {
  it('reads probe lines', () => {
    const s = parseRemoteDepProbe('PJ=abc\nPL=def\nNM=1\n')
    expect(s.packageJson).toBe('abc')
    expect(s.hasNodeModules).toBe(true)
  })
})