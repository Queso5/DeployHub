/** Documented patterns omitted from remote backup tar (names only in meta). */
export const BACKUP_SECRET_EXCLUDE_PATTERNS = [
  '.env',
  '.env.* (except .env.example)',
  '*.pem',
  '*.key'
] as const

export function archiveEntryLooksLikeSecret(entryPath: string): boolean {
  const parts = entryPath.replace(/\\/g, '/').split('/')
  for (const base of parts) {
    if (base === '.env') return true
    if (base === '.env.example') continue
    if (base.startsWith('.env.')) return true
    if (base.endsWith('.pem') || base.endsWith('.key')) return true
  }
  return false
}

export function assertNoSecretPathsInArchive(entries: readonly string[]): void {
  const bad = entries.filter((e) => archiveEntryLooksLikeSecret(e))
  if (bad.length) {
    throw new Error(`Backup archive must not contain secret files (found: ${bad.slice(0, 5).join(', ')})`)
  }
}