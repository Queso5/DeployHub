import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'fs'
import type { Readable } from 'stream'
import { join } from 'path'
import type { BackupMeta } from './meta'
import { formatBackupId, isBackupId } from './backupIds'
import { availableBytes, assertLocalSpaceForEstimate, BACKUP_SIZE_CONFIRM_BYTES } from './diskSpace'
import { removeStalePartials } from './stalePartial'
import { buildRemoteDuEstimateCommand, buildRemoteTarStreamCommand } from './remoteItems'
import { hashStreamPipe, verifyArchiveReadable, verifySha256 } from './verify'
import { resolveTargetBackupsDir } from './paths'

export const REMOTE_NOTHING_TO_BACKUP = 42

export type BackupProgressHandler = (bytes: number) => void

export type RemoteBackupExec = {
  execCapture(command: string): Promise<{ code: number; stdout: string; stderr: string }>
  execStream(command: string): Promise<{
    stdout: Readable
    stderr: string[]
    close: Promise<number>
  }>
}

export type CreateBackupInput = {
  backupsRoot: string
  projectSlug: string
  targetSlug: string
  projectId: string
  targetId: string
  host: string
  remoteRoot: string
  items: readonly string[]
  existingItems: readonly string[]
  deployId?: string
  replacedBy?: string
  previousCommit?: string
  kind: BackupMeta['kind']
  remote: RemoteBackupExec
  onProgress?: BackupProgressHandler
}

export type CreateBackupResult =
  | { ok: true; backupId: string; sizeBytes: number; sha256: string; skipped: false }
  | { ok: true; skipped: true; reason: 'nothing-to-back-up' }

export function allocateBackupId(targetDir: string, at: Date): string {
  let suffix: number | undefined
  for (;;) {
    const id = formatBackupId(at, suffix)
    const partial = `${id}.partial`
    const final = join(targetDir, id)
    const partPath = join(targetDir, partial)
    if (!existsSync(final) && !existsSync(partPath)) return id
    suffix = (suffix ?? 1) + 1
    if (suffix > 99) throw new Error('Too many backup id collisions in one second')
  }
}

function writeMetaAtomic(dir: string, meta: BackupMeta): void {
  const final = join(dir, 'meta.json')
  const tmp = join(dir, 'meta.json.tmp')
  writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf8')
  renameSync(tmp, final)
}

export async function createBackup(input: CreateBackupInput): Promise<CreateBackupResult> {
  const targetDir = resolveTargetBackupsDir(input.backupsRoot, input.projectSlug, input.targetSlug)
  mkdirSync(targetDir, { recursive: true })
  removeStalePartials(targetDir)

  if (!input.existingItems.length) {
    return { ok: true, skipped: true, reason: 'nothing-to-back-up' }
  }

  const duCmd = buildRemoteDuEstimateCommand(input.remoteRoot, input.existingItems)
  const du = await input.remote.execCapture(duCmd)
  const estimateKb = Number(du.stdout.trim()) || 0
  const estimateBytes = estimateKb * 1024
  void (estimateBytes > BACKUP_SIZE_CONFIRM_BYTES)

  assertLocalSpaceForEstimate(availableBytes(targetDir), estimateBytes)

  const backupId = allocateBackupId(targetDir, new Date())
  if (!isBackupId(backupId)) throw new Error('Internal backup id error')

  const partialName = `${backupId}.partial`
  const partialDir = join(targetDir, partialName)
  mkdirSync(partialDir, { recursive: true })
  const tgzPath = join(partialDir, 'backup.tgz')

  const tarCmd = buildRemoteTarStreamCommand(input.remoteRoot, input.existingItems)
  let exitCode: number
  let sha256 = ''
  let sizeBytes = 0

  try {
    const stream = await input.remote.execStream(tarCmd)
    const file = createWriteStream(tgzPath, { flags: 'w' })
    const hashPromise = hashStreamPipe(stream.stdout, file, (n) => {
      sizeBytes = n
      input.onProgress?.(n)
    })
    exitCode = await stream.close
    sha256 = await hashPromise.sha256
    const errText = stream.stderr.join('')
    if (exitCode === REMOTE_NOTHING_TO_BACKUP) {
      rmSync(partialDir, { recursive: true, force: true })
      return { ok: true, skipped: true, reason: 'nothing-to-back-up' }
    }
    if (exitCode !== 0) {
      throw new Error(`Remote backup tar failed (exit ${exitCode}): ${errText}`.trim())
    }

    await verifyArchiveReadable(tgzPath, input.existingItems)
    await verifySha256(tgzPath, sha256)

    const meta: BackupMeta = {
      projectId: input.projectId,
      targetId: input.targetId,
      timestamp: new Date().toISOString(),
      host: input.host,
      remotePath: input.remoteRoot,
      items: [...input.items],
      sizeBytes,
      sha256,
      deployId: input.deployId,
      replacedBy: input.replacedBy,
      previousCommit: input.previousCommit,
      kind: input.kind,
      verified: true
    }
    writeMetaAtomic(partialDir, meta)
    const finalDir = join(targetDir, backupId)
    renameSync(partialDir, finalDir)
    return { ok: true, backupId, sizeBytes, sha256, skipped: false }
  } catch (err) {
    rmSync(partialDir, { recursive: true, force: true })
    throw err
  }
}

export function listCompletedBackupIds(targetDir: string): string[] {
  if (!existsSync(targetDir)) return []
  return readdirSync(targetDir).filter((n) => isBackupId(n))
}