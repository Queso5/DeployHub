import { describe, expect, it } from 'vitest'
import { migrateLegacyIfNeeded, type AppSettings } from './types'

describe('migrateLegacyIfNeeded', () => {
  it('does not inject a hardcoded default SSH user', () => {
    const settings: AppSettings = {
      projects: [],
      knownHosts: {},
      lastProject: '/srv/apps/demo',
      keyPath: '/home/user/.ssh/id_ed25519'
    }
    const migrated = migrateLegacyIfNeeded(settings)
    expect(migrated).toBe(true)
    expect(settings.projects).toHaveLength(1)
    expect(settings.projects[0]?.defaultUser).toBe('')
  })
})