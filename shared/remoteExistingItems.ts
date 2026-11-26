import { quoteShellSingle } from './deployRemoteScripts'

export function buildRemoteExistingItemsProbe(remoteRoot: string, items: readonly string[]): string {
  const B = quoteShellSingle(remoteRoot.replace(/\/+$/, ''))
  const body = items.map((item) => {
    const n = quoteShellSingle(item)
    return `if [ -e "$B/${n}" ] || [ -d "$B/${n}" ]; then echo "EXIST:${item}"; fi`
  })
  return ['set -e', `B=${B}`, ...body].join('\n')
}

export function parseRemoteExistingItems(stdout: string): string[] {
  const out: string[] = []
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^EXIST:(.+)$/.exec(line.trim())
    if (m) out.push(m[1]!)
  }
  return [...new Set(out)]
}