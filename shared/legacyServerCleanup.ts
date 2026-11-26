import { quoteShellSingle } from './deployRemoteScripts'

export type LegacyCleanupItem = {
  name: string
  bytes: number
}

/** Read-only probe for whitelisted legacy paths (no wildcards). */
export function buildLegacyRemoteProbeScript(target: string, whitelistNames: readonly string[]): string {
  const B = quoteShellSingle(target.replace(/\/+$/, ''))
  const lines = whitelistNames.map((name) => {
    const n = quoteShellSingle(name)
    return [
      `if [ -e "$B/${name}" ] || [ -d "$B/${name}" ] || [ -f "$B/${name}" ]; then`,
      `  sz=$(du -sk "$B/${n}" 2>/dev/null | awk '{print $1}')`,
      '  sz=${sz:-0}',
      `  echo "LEGACY:${name}:$sz"`,
      'fi'
    ].join('\n')
  })
  return ['set -e', `B=${B}`, ...lines].join('\n')
}

export function parseLegacyRemoteProbe(stdout: string): LegacyCleanupItem[] {
  const out: LegacyCleanupItem[] = []
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^LEGACY:([^:]+):(\d+)$/.exec(line.trim())
    if (!m) continue
    out.push({ name: m[1]!, bytes: Number(m[2]) * 1024 })
  }
  return out
}

export function legacyWhitelistForBackend(sourceFolder: string, rootFiles: readonly string[]): string[] {
  return [
    `${sourceFolder}.old`,
    ...rootFiles.map((f) => `${f}.old`),
    'node_modules.old',
    '.deployhub-last-swap'
  ]
}

export function legacyWhitelistForFrontend(distFolder: string): string[] {
  return [`${distFolder}.old`, '.deployhub-last-swap']
}

export function buildLegacyRemoteDeleteScript(target: string, whitelistNames: readonly string[]): string {
  const B = quoteShellSingle(target.replace(/\/+$/, ''))
  const lines = whitelistNames.map((name) => {
    const n = quoteShellSingle(name)
    return [
      `if [ -d "$B/${name}" ]; then rm -rf "$B/${n}"; elif [ -e "$B/${name}" ]; then rm -f "$B/${n}"; fi`
    ].join('\n')
  })
  return ['set -e', `B=${B}`, ...lines].join('\n')
}