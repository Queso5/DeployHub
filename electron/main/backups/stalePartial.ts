import { readdirSync, rmSync, statSync } from 'fs'
import { join } from 'path'
import { backupDirNameFromPartial, isPartialBackupDirName } from './backupIds'

const PARTIAL_MAX_AGE_MS = 60 * 60 * 1000

export function removeStalePartials(targetDir: string, nowMs = Date.now()): string[] {
  const removed: string[] = []
  let names: string[]
  try {
    names = readdirSync(targetDir)
  } catch {
    return removed
  }
  for (const name of names) {
    if (!isPartialBackupDirName(name)) continue
    if (!backupDirNameFromPartial(name)) continue
    const partial = join(targetDir, name)
    try {
      const st = statSync(partial)
      if (nowMs - st.mtimeMs > PARTIAL_MAX_AGE_MS) {
        rmSync(partial, { recursive: true, force: true })
        removed.push(name)
      }
    } catch {
      /* ignore */
    }
  }
  return removed
}