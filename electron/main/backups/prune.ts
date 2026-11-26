import { isBackupId, isPartialBackupDirName, parseBackupIdTimestamp } from './backupIds'

export type ListedBackupDir = { name: string }

/**
 * Pure: given directory names under a target folder, return names to delete (oldest first)
 * keeping the newest `keep` backups ordered by parsed timestamp in the folder name.
 */
export function selectBackupDirsToPrune(dirNames: readonly string[], keep: number): string[] {
  const n = Math.max(1, Math.min(20, Math.floor(keep)))
  const candidates: { name: string; ts: number }[] = []
  for (const name of dirNames) {
    if (isPartialBackupDirName(name)) continue
    if (!isBackupId(name)) continue
    const dt = parseBackupIdTimestamp(name)
    if (!dt) continue
    candidates.push({ name, ts: dt.getTime() })
  }
  candidates.sort((a, b) => b.ts - a.ts || b.name.localeCompare(a.name))
  if (candidates.length <= n) return []
  return candidates.slice(n).map((c) => c.name)
}