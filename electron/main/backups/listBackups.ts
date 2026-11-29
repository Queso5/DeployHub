import { existsSync, readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import { isBackupId, isPartialBackupDirName } from './backupIds'
import { backupMetaSchema, type BackupListItem } from './meta'
import { resolveTargetBackupsDir } from './paths'

export function listBackupsForTarget(
  backupsRoot: string,
  projectSlug: string,
  envSegment: string,
  targetSlug: string
): BackupListItem[] {
  const targetDir = resolveTargetBackupsDir(backupsRoot, projectSlug, envSegment, targetSlug)
  if (!existsSync(targetDir)) return []
  const out: BackupListItem[] = []
  for (const name of readdirSync(targetDir)) {
    if (isPartialBackupDirName(name)) continue
    if (!isBackupId(name)) continue
    const dir = join(targetDir, name)
    const metaPath = join(dir, 'meta.json')
    const tgz = join(dir, 'backup.tgz')
    if (!existsSync(tgz)) {
      out.push({
        backupId: name,
        timestamp: '',
        sizeBytes: 0,
        kind: 'deploy',
        verified: false,
        damaged: true
      })
      continue
    }
    if (!existsSync(metaPath)) {
      out.push({
        backupId: name,
        timestamp: '',
        sizeBytes: 0,
        kind: 'deploy',
        verified: false,
        damaged: true
      })
      continue
    }
    try {
      const raw = JSON.parse(readFileSync(metaPath, 'utf8'))
      const meta = backupMetaSchema.parse(raw)
      out.push({
        backupId: name,
        timestamp: meta.timestamp,
        sizeBytes: meta.sizeBytes,
        kind: meta.kind,
        previousCommit: meta.previousCommit,
        replacedBy: meta.replacedBy,
        verified: meta.verified === true
      })
    } catch {
      out.push({
        backupId: name,
        timestamp: '',
        sizeBytes: 0,
        kind: 'deploy',
        verified: false,
        damaged: true
      })
    }
  }
  out.sort((a, b) => b.backupId.localeCompare(a.backupId))
  return out
}