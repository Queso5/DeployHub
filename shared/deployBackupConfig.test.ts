import { describe, expect, it } from 'vitest'
import { effectiveBackupEnabled, effectiveBackupKeep, parseDeployBackupConfig } from './deployBackupConfig'

describe('deployBackupConfig', () => {
  it('defaults enabled true and keep 3', () => {
    expect(parseDeployBackupConfig({})).toEqual({})
    expect(effectiveBackupEnabled(undefined)).toBe(true)
    expect(effectiveBackupKeep(undefined)).toBe(3)
  })

  it('rejects invalid keep', () => {
    expect(() => parseDeployBackupConfig({ keep: 0 })).toThrow()
  })
})