import { quoteShellSingle } from '@shared/deployRemoteScripts'

export type BackupItemSpec = {
  remoteRoot: string
  sourceFolder?: string
  rootFiles?: readonly string[]
  distFolder?: string
}

/** Remote paths relative to remoteRoot included in backup (no node_modules, .git, .old, .deployhub-*). */
export function plannedBackupItems(spec: BackupItemSpec): string[] {
  const items: string[] = []
  if (spec.sourceFolder) items.push(spec.sourceFolder)
  if (spec.distFolder) items.push(spec.distFolder)
  if (spec.rootFiles) items.push(...spec.rootFiles)
  items.push('.deployhub-version')
  return [...new Set(items)]
}

/** Explicit tar stream when caller already filtered existing items. */
export function buildRemoteTarStreamCommand(remoteRoot: string, existingItems: readonly string[]): string {
  if (!existingItems.length) return 'exit 42'
  const root = quoteShellSingle(remoteRoot.replace(/\/+$/, ''))
  const args = existingItems.map((i) => quoteShellSingle(i)).join(' ')
  return [
    `tar -czf - -C ${root}`,
    '--exclude=node_modules',
    '--exclude=.git',
    "--exclude='*.old'",
    "--exclude='.deployhub-*'",
    '--exclude=.env',
    "--exclude='.env.*'",
    "--exclude='*.pem'",
    "--exclude='*.key'",
    args
  ].join(' ')
}

export function buildRemoteDuEstimateCommand(remoteRoot: string, items: readonly string[]): string {
  const root = quoteShellSingle(remoteRoot.replace(/\/+$/, ''))
  const parts = items.map((i) => quoteShellSingle(i))
  const paths = parts.map((p) => `${root}/${p}`).join(' ')
  return `du -sk ${paths} 2>/dev/null | awk '{s+=$1} END {print s+0}'`
}