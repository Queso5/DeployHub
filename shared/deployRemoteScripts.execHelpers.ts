import { spawnSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { join, relative } from 'path'

export const DEPLOYHUB_SWAP_MARKER = '.deployhub-last-swap'

export function resolveRealBinary(binName: string): string {
  const r = spawnSync('bash', ['-c', `command -v ${binName}`], { encoding: 'utf8' })
  const p = r.stdout.trim()
  if (!p) throw new Error(`Real binary not found: ${binName}`)
  return p
}

export function makeFailingShim(
  shimRoot: string,
  binName: string,
  failAtCall: number | null,
  options?: { counterSuffix?: string; passThroughLog?: string }
): { shimDir: string; counterFile: string; env: NodeJS.ProcessEnv } {
  mkdirSync(shimRoot, { recursive: true })
  const counterFile = join(shimRoot, `${binName}${options?.counterSuffix ?? ''}.count`)
  const real = resolveRealBinary(binName)
  const shimPath = join(shimRoot, binName)
  const failLine =
    failAtCall === null
      ? ''
      : `if [ "$n" -eq ${failAtCall} ]; then echo "simulated ${binName} failure at call $n" >&2; exit 1; fi`
  const logLine = options?.passThroughLog
    ? `echo "DEPLOYHUB_SHIM:${binName}:$*" >> '${options.passThroughLog.replace(/'/g, `'\\''`)}'`
    : ''
  writeFileSync(
    shimPath,
    `#!/usr/bin/env bash
set -e
c='${counterFile.replace(/'/g, `'\\''`)}'
n=$(cat "$c" 2>/dev/null || echo 0)
n=$((n+1))
echo "$n" > "$c"
${failLine}
${logLine}
exec '${real.replace(/'/g, `'\\''`)}' "$@"
`,
    { mode: 0o755 }
  )
  return {
    shimDir: shimRoot,
    counterFile,
    env: {
      ...process.env,
      PATH: `${shimRoot}:${process.env.PATH ?? ''}`
    }
  }
}

export function readShimCallCount(counterFile: string): number {
  if (!existsSync(counterFile)) return 0
  return Number(readFileSync(counterFile, 'utf8').trim()) || 0
}

export type DirEntrySnap = { path: string; type: 'file' | 'dir'; sha256: string | null }

export function snapshotDir(root: string, opts?: { ignore?: string[] }): DirEntrySnap[] {
  const ignore = new Set(opts?.ignore ?? [])
  const out: DirEntrySnap[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (ignore.has(name)) continue
      const abs = join(dir, name)
      const rel = relative(root, abs).replace(/\\/g, '/')
      const st = statSync(abs)
      if (st.isDirectory()) {
        out.push({ path: rel, type: 'dir', sha256: null })
        walk(abs)
      } else if (st.isFile()) {
        out.push({ path: rel, type: 'file', sha256: createHash('sha256').update(readFileSync(abs)).digest('hex') })
      }
    }
  }
  if (existsSync(root)) walk(root)
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

export function snapshotsEqual(a: DirEntrySnap[], b: DirEntrySnap[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}