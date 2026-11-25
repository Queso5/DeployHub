import { createHash } from 'crypto'
import { quoteShellSingle } from './deployRemoteScripts'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

export type InstallDepsMode = 'warn' | 'auto' | 'fail'

export function parseInstallDepsMode(raw: unknown, backendLabel: string): InstallDepsMode | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (raw === 'warn' || raw === 'auto' || raw === 'fail') return raw
  throw new Error(
    `deploy.config.json: backend '${backendLabel}' installDeps must be "warn", "auto", or "fail".`
  )
}

export function effectiveInstallDepsMode(raw: InstallDepsMode | undefined): InstallDepsMode {
  return raw ?? 'warn'
}

export function hashPackageFileUtf8(filePath: string): string {
  const text = readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n')
  return createHash('sha256').update(text, 'utf8').digest('hex').toLowerCase()
}

export function localBackendDepHashes(
  backendRoot: string
): { packageJson: string | null; packageLock: string | null; hasLockFile: boolean } {
  const pj = join(backendRoot, 'package.json')
  const pl = join(backendRoot, 'package-lock.json')
  return {
    packageJson: existsSync(pj) ? hashPackageFileUtf8(pj) : null,
    packageLock: existsSync(pl) ? hashPackageFileUtf8(pl) : null,
    hasLockFile: existsSync(pl)
  }
}

export type RemoteDepSnapshot = {
  packageJson: string
  packageLock: string
  hasNodeModules: boolean
}

export function depsManifestChanged(
  local: { packageJson: string | null; packageLock: string | null; hasLockFile: boolean },
  remote: RemoteDepSnapshot
): boolean {
  if (!remote.hasNodeModules) return true
  if (local.packageJson && remote.packageJson && local.packageJson !== remote.packageJson) return true
  if (local.hasLockFile) {
    if (!remote.packageLock || local.packageLock !== remote.packageLock) return true
  } else if (local.packageJson && remote.packageJson && local.packageJson !== remote.packageJson) {
    return true
  }
  return false
}

export function buildRemoteDepProbeScript(backendRoot: string): string {
  const B = quoteShellSingle(backendRoot.replace(/\/+$/, ''))
  return [
    'set -e',
    'B=' + B,
    'PJ=""',
    'PL=""',
    'NM=0',
    '[ -f "$B/package.json" ] && PJ=$(tr -d \'\\r\' < "$B/package.json" | sha256sum | cut -d\' \' -f1)',
    '[ -f "$B/package-lock.json" ] && PL=$(tr -d \'\\r\' < "$B/package-lock.json" | sha256sum | cut -d\' \' -f1)',
    '[ -d "$B/node_modules" ] && NM=1',
    'echo "PJ=$PJ"',
    'echo "PL=$PL"',
    'echo "NM=$NM"'
  ].join('\n')
}

export function parseRemoteDepProbe(output: string): RemoteDepSnapshot {
  const lines = output.split('\n')
  let packageJson = ''
  let packageLock = ''
  let hasNodeModules = false
  for (const line of lines) {
    if (line.startsWith('PJ=')) packageJson = line.slice(3).trim()
    if (line.startsWith('PL=')) packageLock = line.slice(3).trim()
    if (line.startsWith('NM=')) hasNodeModules = line.slice(3).trim() === '1'
  }
  return { packageJson, packageLock, hasNodeModules }
}