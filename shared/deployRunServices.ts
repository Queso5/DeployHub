import type { Client } from 'ssh2'
import type { Readable } from 'stream'
import type { LegacyCleanupItem } from './legacyServerCleanup'

export type RemoteStreamClose = {
  exitCode: number | null
  signal?: string | null
}

export type RemoteBackupExec = {
  execCapture(command: string): Promise<{ code: number; stdout: string; stderr: string }>
  execStream(command: string): Promise<{
    stdout: Readable
    stderr: string[]
    close: Promise<RemoteStreamClose>
  }>
}

export type TargetDeployKind = 'frontend' | 'backend'

export type TargetBackupContext = {
  targetId: string
  label: string
  remoteRoot: string
  kind: TargetDeployKind
  plannedItems: string[]
}

export type TargetBackupResult =
  | { status: 'verified'; backupId: string }
  | { status: 'skipped'; reason: 'disabled' | 'nothing-to-back-up' | 'continue-without-backup' }
  | { status: 'failed'; error: string; userCancelled?: boolean }

export type LegacyCleanupOffer = {
  targetLabel: string
  items: LegacyCleanupItem[]
}

export type DeployRunServices = {
  projectId: string
  backupEnabled: boolean
  backupKeep: number
  ensureBackupRoot?: () => Promise<string | null>
  onBackupFailure?: (error: string, targetLabel: string) => Promise<'continue' | 'cancel'>
  runTargetBackup?: (ssh: Client, exec: RemoteBackupExec, ctx: TargetBackupContext) => Promise<TargetBackupResult>
  onLegacyCleanup?: (offer: LegacyCleanupOffer) => Promise<'delete' | 'keep'>
  legacyCleanupDeclined?: boolean
  pruneTargetBackups?: (targetId: string, keepNewestId: string | undefined) => Promise<void>
  latestLocalBackupHint?: (targetId: string) => string | null
}