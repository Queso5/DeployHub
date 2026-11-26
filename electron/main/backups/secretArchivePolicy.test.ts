import { describe, expect, it } from 'vitest'
import { archiveEntryLooksLikeSecret, assertNoSecretPathsInArchive } from './secretArchivePolicy'

describe('secretArchivePolicy', () => {
  it('flags secrets but allows .env.example', () => {
    expect(archiveEntryLooksLikeSecret('src/.env')).toBe(true)
    expect(archiveEntryLooksLikeSecret('src/.env.production')).toBe(true)
    expect(archiveEntryLooksLikeSecret('src/.env.example')).toBe(false)
    expect(archiveEntryLooksLikeSecret('certs/server.pem')).toBe(true)
    expect(archiveEntryLooksLikeSecret('package.json')).toBe(false)
  })

  it('rejects archives containing secret paths', () => {
    expect(() => assertNoSecretPathsInArchive(['src/index.js', 'src/.env'])).toThrow(/secret/)
    expect(() => assertNoSecretPathsInArchive(['src/.env.example'])).not.toThrow()
  })
})