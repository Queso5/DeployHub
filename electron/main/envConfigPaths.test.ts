import { describe, expect, it } from 'vitest'
import { resolveConfigPathInProject } from './envConfigPaths'

describe('resolveConfigPathInProject', () => {
  it('rejects path traversal', () => {
    expect(() => resolveConfigPathInProject('C:\\repo', '../secrets.json')).toThrow()
    expect(() => resolveConfigPathInProject('/repo', '../../etc/passwd')).toThrow()
  })

  it('resolves root config names', () => {
    const p = resolveConfigPathInProject('C:\\repo', 'uat-deploy.config.json')
    expect(p.replace(/\\/g, '/').endsWith('/repo/uat-deploy.config.json')).toBe(true)
  })
})