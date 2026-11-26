import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { deployHubBackupsPath, DEPLOYHUB_BACKUPS_DIR } from './paths'

export type PickBackupRootResult =
  | { ok: true; backupRoot: string }
  | { ok: false; error: string }

export function ensureDeployHubBackupsDir(pickedParent: string): PickBackupRootResult {
  const parent = pickedParent.replace(/[/\\]+$/, '')
  if (!parent) return { ok: false, error: 'No folder selected.' }
  let resolved: string
  try {
    resolved = deployHubBackupsPath(parent)
  } catch {
    return { ok: false, error: 'Invalid folder path.' }
  }
  try {
    mkdirSync(resolved, { recursive: true })
  } catch {
    return { ok: false, error: `Could not create ${DEPLOYHUB_BACKUPS_DIR} folder (not writable or unavailable).` }
  }
  const probe = join(resolved, `.write-test-${process.pid}`)
  try {
    writeFileSync(probe, 'ok', 'utf8')
    rmSync(probe, { force: true })
  } catch {
    return { ok: false, error: 'Backups folder is not writable.' }
  }
  return { ok: true, backupRoot: resolved }
}

export function validateExistingBackupRoot(path: string): PickBackupRootResult {
  if (!path?.trim()) return { ok: false, error: 'Backups location is not configured.' }
  const p = path.replace(/[/\\]+$/, '')
  if (!existsSync(p)) return { ok: false, error: 'Backups folder does not exist.' }
  try {
    mkdirSync(p, { recursive: true })
  } catch {
    return { ok: false, error: 'Backups folder is not writable or unavailable.' }
  }
  const probe = join(p, `.write-test-${process.pid}`)
  try {
    writeFileSync(probe, 'ok', 'utf8')
    rmSync(probe, { force: true })
  } catch {
    return { ok: false, error: 'Backups folder is not writable.' }
  }
  return { ok: true, backupRoot: p }
}