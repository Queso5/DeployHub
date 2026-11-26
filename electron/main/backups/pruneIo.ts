import { existsSync, readdirSync, realpathSync, rmSync } from 'fs'
import { join } from 'path'
import { assertPathInsideRoot, resolveTargetBackupsDir } from './paths'
import { selectBackupDirsToPrune } from './prune'

export function pruneBackupsIo(
  backupsRoot: string,
  projectSlug: string,
  targetSlug: string,
  keep: number,
  neverDeleteId?: string
): string[] {
  const targetDir = resolveTargetBackupsDir(backupsRoot, projectSlug, targetSlug)
  if (!existsSync(targetDir)) return []
  const names = readdirSync(targetDir)
  const toDelete = selectBackupDirsToPrune(names, keep).filter((id) => id !== neverDeleteId)
  const rootReal = realpathSync(backupsRoot)
  const deleted: string[] = []
  for (const id of toDelete) {
    const dir = join(targetDir, id)
    assertPathInsideRoot(dir, rootReal)
    rmSync(dir, { recursive: true, force: true })
    deleted.push(id)
  }
  return deleted
}