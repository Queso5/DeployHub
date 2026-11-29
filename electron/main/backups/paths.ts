import { existsSync, mkdirSync, realpathSync } from 'fs'
import { isAbsolute, join, relative, resolve, sep } from 'path'
import { isBackupId } from './backupIds'

export const DEPLOYHUB_BACKUPS_DIR = 'DeployHub-Backups'

export function deployHubBackupsPath(pickedRoot: string): string {
  return join(pickedRoot.replace(/[/\\]+$/, ''), DEPLOYHUB_BACKUPS_DIR)
}

export function resolveBackupVersionDir(
  backupsRoot: string,
  projectSlug: string,
  envSegment: string,
  targetSlug: string,
  backupId: string
): string {
  if (!isBackupId(backupId)) throw new Error('Invalid backup id')
  for (const part of [projectSlug, envSegment, targetSlug]) {
    if (!part || part.includes('..') || part.includes('/') || part.includes('\\') || part.includes('\0')) {
      throw new Error('Invalid slug')
    }
  }
  const root = resolve(backupsRoot)
  mkdirSync(root, { recursive: true })
  const candidate = resolve(join(root, projectSlug, envSegment, targetSlug, backupId))
  assertPathInsideRoot(candidate, root)
  return candidate
}

export function assertPathInsideRoot(candidate: string, root: string): void {
  const rootRes = resolve(root)
  const candRes = resolve(candidate)
  const rootPrefix = rootRes.endsWith(sep) ? rootRes : rootRes + sep
  if (candRes !== rootRes && !candRes.startsWith(rootPrefix)) {
    throw new Error('Path escapes backups root')
  }
  const rootReal = existsSync(rootRes) ? realpathSync(rootRes) : rootRes
  const suffix = relative(rootRes, candRes)
  if (isAbsolute(suffix) || suffix.split(/[/\\]/).includes('..')) {
    throw new Error('Path escapes backups root')
  }
  let probe = rootRes
  for (const part of suffix.split(/[/\\]/).filter(Boolean)) {
    probe = join(probe, part)
    if (!existsSync(probe)) continue
    const probeReal = realpathSync(probe)
    const rel = relative(rootReal, probeReal)
    if (isAbsolute(rel) || rel.split(/[/\\]/).includes('..')) {
      throw new Error('Path escapes backups root')
    }
  }
}

export function resolveTargetBackupsDir(
  backupsRoot: string,
  projectSlug: string,
  envSegment: string,
  targetSlug: string
): string {
  for (const part of [projectSlug, envSegment, targetSlug]) {
    if (!part || part.includes('..') || part.includes('/') || part.includes('\\')) {
      throw new Error('Invalid slug')
    }
  }
  const root = resolve(backupsRoot)
  mkdirSync(root, { recursive: true })
  const candidate = resolve(join(root, projectSlug, envSegment, targetSlug))
  assertPathInsideRoot(candidate, root)
  return candidate
}