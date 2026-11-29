import type { Client } from 'ssh2'
import { createBackup } from './backups/createBackup'
import { projectSlug, targetSlug } from './backups/slugs'
import type { TargetBackupContext, TargetBackupResult, RemoteBackupExec } from '@shared/deployRunServices'
import { buildRemoteExistingItemsProbe, parseRemoteExistingItems } from '@shared/remoteExistingItems'

type BackupBridgeOpts = {
  backupsRoot: string
  projectId: string
  projectDisplayName: string
  envSegment: string
  host: string
  onWarning: (line: string) => void
}

export function createDeployRunTargetBackup(
  opts: BackupBridgeOpts
): (ssh: Client, exec: RemoteBackupExec, ctx: TargetBackupContext) => Promise<TargetBackupResult> {
  return async (_ssh: Client, exec: RemoteBackupExec, ctx: TargetBackupContext): Promise<TargetBackupResult> => {
    const script = buildRemoteExistingItemsProbe(ctx.remoteRoot, ctx.plannedItems)
    const probe = await exec.execCapture(script)
    const existing = parseRemoteExistingItems(probe.stdout)
    if (probe.code !== 0 && !existing.length) {
      return { status: 'failed', error: `Could not probe remote paths: ${probe.stderr} ${probe.stdout}`.trim() }
    }
    if (!existing.length) {
      return { status: 'skipped', reason: 'nothing-to-back-up' }
    }
    try {
      const res = await createBackup({
        backupsRoot: opts.backupsRoot,
        projectSlug: projectSlug(opts.projectId, opts.projectDisplayName),
        envSegment: opts.envSegment,
        targetSlug: targetSlug(ctx.targetId, ctx.label),
        projectId: opts.projectId,
        targetId: ctx.targetId,
        host: opts.host,
        remoteRoot: ctx.remoteRoot,
        items: [...ctx.plannedItems],
        existingItems: existing,
        kind: 'deploy',
        remote: exec,
        onWarning: (m) => opts.onWarning(m)
      })
      if (res.skipped) {
        return { status: 'skipped', reason: 'nothing-to-back-up' }
      }
      return { status: 'verified', backupId: res.backupId }
    } catch (err) {
      return { status: 'failed', error: (err as Error).message }
    }
  }
}