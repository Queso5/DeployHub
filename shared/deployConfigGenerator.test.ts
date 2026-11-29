import { describe, expect, it } from 'vitest'
import { generateDeployConfig } from './deployConfigGenerator'
import { parseDeployConfigJson } from './types'

describe('generateDeployConfig', () => {
  it('emits remotePath on each target so parse + validate succeed', () => {
    const json = generateDeployConfig([
      { folderName: 'frontend-ess', included: true, isFrontend: true },
      { folderName: 'backend-hr', included: true, isFrontend: false }
    ])
    const cfg = parseDeployConfigJson(json)
    expect(cfg.frontends).toHaveLength(1)
    expect(cfg.frontends[0].remotePath).toBe('/var/www/your-app/frontend-ess')
    expect(cfg.backends).toHaveLength(1)
    expect(cfg.backends[0].remotePath).toBe('/var/www/your-app/backend-hr')
    expect(json).not.toMatch(/remoteRoot|"remote":/)
  })
})