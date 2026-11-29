import { existsSync, readdirSync, realpathSync, rmSync } from 'fs'
import { join } from 'path'
import { assertPathInsideRoot, resolveTargetBackupsDir } from './paths'
import { selectBackupDirsToPrune } from './prune'
import { targetBackupMutex } from './targetMutex'

export async function pruneBackupsIo(
  backupsRoot: string,
  projectSlug: string,
  envSegment: string,
  targetSlug: string,
  keep: number,
  neverDeleteId: string | undefined,
  projectId: string,
  targetId: string
): Promise<string[]> {
  const key = targetBackupMutex.targetKey(projectId, targetId)
  return targetBackupMutex.run(key, async () =>
    pruneBackupsIoUnlocked(backupsRoot, projectSlug, envSegment, targetSlug, keep, neverDeleteId)
  )
}

function pruneBackupsIoUnlocked(
  backupsRoot: string,
  projectSlug: string,
  envSegment: string,
  targetSlug: string,
  keep: number,
  neverDeleteId?: string
): string[] {
  const targetDir = resolveTargetBackupsDir(backupsRoot, projectSlug, envSegment, targetSlug)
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