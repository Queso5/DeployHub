export type BackupKind = 'deploy' | 'pre-rollback'

export type BackupListItem = {
  backupId: string
  timestamp: string
  sizeBytes: number
  kind: BackupKind
  previousCommit?: string
  replacedBy?: string
  verified: boolean
  damaged?: boolean
}