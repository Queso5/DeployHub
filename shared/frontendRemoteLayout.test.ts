import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { listFrontendDistManifest, effectiveFrontendRemoteLayout, validateFrontendLayoutConfig } from './frontendRemoteLayout'
import { parseDeployConfigJson, type FrontendItem } from './types'

describe('effectiveFrontendRemoteLayout', () => {
  it('defaults to nested', () => {
    expect(effectiveFrontendRemoteLayout({ local: 'fe', remotePath: '/x/y', build: '', distFolder: 'dist' })).toBe(
      'nested'
    )
  })
})

describe('listFrontendDistManifest', () => {
  it('lists top-level dist entries and skips preserveRemote', () => {
    const root = mkdtempSync(join(tmpdir(), 'dh-flat-'))
    const dist = join(root, 'dist')
    mkdirSync(join(dist, 'assets'), { recursive: true })
    writeFileSync(join(dist, 'index.html'), '<html></html>')
    writeFileSync(join(dist, 'env.js'), 'window.ENV=1')

    const m = listFrontendDistManifest(dist, ['env.js'])
    expect(m.swapNames).toContain('index.html')
    expect(m.swapNames).toContain('assets')
    expect(m.swapNames).not.toContain('env.js')
    rmSync(root, { recursive: true, force: true })
  })
})

describe('parseDeployConfigJson frontend layout', () => {
  it('parses flat layout and preserveRemote', () => {
    const cfg = parseDeployConfigJson(`{
      "host": "1.2.3.4",
      "port": 22,
      "frontends": [{
        "local": "fe",
        "remotePath": "/var/www/app/fe",
        "build": "npm run build",
        "distFolder": "dist",
        "remoteLayout": "flat",
        "preserveRemote": ["env.js"]
      }],
      "backends": []
    }`)
    expect(cfg.frontends[0].remoteLayout).toBe('flat')
    expect(cfg.frontends[0].preserveRemote).toEqual(['env.js'])
  })

  it('rejects preserveRemote on nested', () => {
    const f: FrontendItem = {
      local: 'fe',
      remotePath: '/var/www/a/b',
      build: '',
      distFolder: 'dist',
      preserveRemote: ['env.js']
    }
    expect(() => validateFrontendLayoutConfig(f)).toThrow(/preserveRemote/)
  })
})