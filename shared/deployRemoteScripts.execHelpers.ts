import { spawnSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { join, relative } from 'path'

import { DEPLOYHUB_PREV_ASIDE, DEPLOYHUB_SWAP_MARKER } from './deployRemoteScripts'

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

export type ExecDiagCtx = {
  scriptName?: string
  fixture?: string
  injectedCommand?: string
  n?: number
  k?: number
  exitCode?: number | null
  runOutput?: string
  serverDir?: string
  note?: string
}

function formatSnapshotDiff(expected: DirEntrySnap[], actual: DirEntrySnap[]): string {
  const em = new Map(expected.map((e) => [e.path, e]))
  const am = new Map(actual.map((e) => [e.path, e]))
  const lines: string[] = []
  for (const [path, exp] of em) {
    const act = am.get(path)
    if (!act) {
      lines.push(`  removed: ${path} (${exp.type}${exp.sha256 ? ` sha=${exp.sha256.slice(0, 12)}` : ''})`)
      continue
    }
    if (exp.type !== act.type || exp.sha256 !== act.sha256) {
      lines.push(
        `  changed: ${path} expected=${exp.type}/${exp.sha256?.slice(0, 12) ?? 'null'} actual=${act.type}/${act.sha256?.slice(0, 12) ?? 'null'}`
      )
    }
    am.delete(path)
  }
  for (const [path, act] of am) {
    lines.push(`  added: ${path} (${act.type}${act.sha256 ? ` sha=${act.sha256.slice(0, 12)}` : ''})`)
  }
  return lines.length ? lines.join('\n') : '(no path-level diff; compare full JSON)'
}

export function lsLaR(dir: string): string {
  if (!existsSync(dir)) return `(missing: ${dir})`
  const q = dir.replace(/'/g, `'\\''`)
  const r = spawnSync('bash', ['-c', `ls -laR '${q}' 2>&1 || true`], { encoding: 'utf8' })
  return r.stdout + r.stderr
}

export function expectSnapshotsEqual(
  actual: DirEntrySnap[],
  expected: DirEntrySnap[],
  ctx: ExecDiagCtx
): void {
  if (snapshotsEqual(actual, expected)) return
  const diff = formatSnapshotDiff(expected, actual)
  const parts = [
    'Snapshot mismatch',
    ctx.scriptName ? `  script: ${ctx.scriptName}` : '',
    ctx.fixture ? `  fixture: ${ctx.fixture}` : '',
    ctx.injectedCommand ? `  injected: ${ctx.injectedCommand}` : '',
    ctx.n !== undefined ? `  N: ${ctx.n}` : '',
    ctx.k !== undefined ? `  K: ${ctx.k}` : '',
    ctx.exitCode !== undefined ? `  exit: ${ctx.exitCode}` : '',
    ctx.note ? `  note: ${ctx.note}` : '',
    'Path diff (expected → actual):',
    diff
  ]
  if (ctx.runOutput?.trim()) {
    parts.push('--- run output ---', ctx.runOutput.trim())
  }
  if (ctx.serverDir) {
    parts.push('--- ls -laR server ---', lsLaR(ctx.serverDir))
  }
  throw new Error(parts.filter(Boolean).join('\n'))
}

export function expectExitStatus(
  run: { status: number | null; out: string },
  expected: number,
  label: string
): void {
  if (run.status === expected) return
  throw new Error(
    `${label}: expected exit ${expected}, got ${run.status ?? 'null'}\n--- stderr/stdout ---\n${run.out}`
  )
}

export function assertExecCleanup(
  server: string,
  archive: string,
  snapBefore: DirEntrySnap[],
  ctx: ExecDiagCtx
): void {
  const problems: string[] = []
  if (existsSync(archive)) {
    problems.push(`archive still exists: ${archive}`)
  }
  const temps = listDeployhubTempNames(server)
  const allowed = new Set([DEPLOYHUB_PREV_ASIDE, DEPLOYHUB_SWAP_MARKER])
  const badTemps = temps.filter((t) => !allowed.has(t) && t !== DEPLOYHUB_SWAP_MARKER)
  if (badTemps.length) {
    problems.push(`leftover .deployhub-* (non-aside): ${badTemps.join(', ')}`)
  }
  if (temps.includes(DEPLOYHUB_PREV_ASIDE)) {
    ctx.note = (ctx.note ? `${ctx.note}; ` : '') + `kept aside: ${DEPLOYHUB_PREV_ASIDE}`
  }
  const after = snapshotDir(server)
  if (!snapshotsEqual(after, snapBefore)) {
    expectSnapshotsEqual(after, snapBefore, { ...ctx, serverDir: server })
    return
  }
  if (problems.length) {
    throw new Error(
      [
        'assertExecCleanup failed',
        ...problems.map((p) => `  ${p}`),
        `  all .deployhub-* under server: ${temps.length ? temps.join(', ') : '(none)'}`,
        ctx.runOutput ? `--- run output ---\n${ctx.runOutput}` : '',
        `--- ls -laR ---\n${lsLaR(server)}`
      ]
        .filter(Boolean)
        .join('\n')
    )
  }
}

export function makeCrossDeviceMvShim(
  shimRoot: string,
  failAtCall: number | null
): { env: NodeJS.ProcessEnv; counterFile: string } {
  mkdirSync(shimRoot, { recursive: true })
  const counterFile = join(shimRoot, 'mv.cross.count')
  const real = resolveRealBinary('mv')
  const failLine =
    failAtCall === null
      ? ''
      : `if [ "$n" -eq ${failAtCall} ]; then echo "simulated mv failure at call $n" >&2; exit 1; fi`
  const shimPath = join(shimRoot, 'mv')
  writeFileSync(
    shimPath,
    `#!/usr/bin/env bash
set -e
c='${counterFile.replace(/'/g, `'\\''`)}'
n=$(cat "$c" 2>/dev/null || echo 0)
n=$((n+1))
echo "$n" > "$c"
args=("$@")
dest="\${args[$((\${#args[@]}-1))]}"
src="\${args[$((\${#args[@]}-2))]}"
sp=$(dirname "$src")
dp=$(dirname "$dest")
if [ "$(stat -c %d "$sp" 2>/dev/null || echo 0)" != "$(stat -c %d "$dp" 2>/dev/null || echo 1)" ]; then
  echo "cross-device move" >&2
  exit 1
fi
${failLine}
exec '${real.replace(/'/g, `'\\''`)}' "$@"
`,
    { mode: 0o755 }
  )
  return {
    counterFile,
    env: { ...process.env, PATH: `${shimRoot}:${process.env.PATH ?? ''}` }
  }
}

export function makeSignalMvShim(
  shimRoot: string,
  failAtCall: number
): { env: NodeJS.ProcessEnv; counterFile: string } {
  mkdirSync(shimRoot, { recursive: true })
  const counterFile = join(shimRoot, 'mv.sig.count')
  const real = resolveRealBinary('mv')
  const shimPath = join(shimRoot, 'mv')
  writeFileSync(
    shimPath,
    `#!/usr/bin/env bash
set -e
c='${counterFile.replace(/'/g, `'\\''`)}'
n=$(cat "$c" 2>/dev/null || echo 0)
n=$((n+1))
echo "$n" > "$c"
if [ "$n" -eq ${failAtCall} ]; then
  kill -TERM "$PPID" 2>/dev/null || true
  echo "simulated mv failure at call $n" >&2
  exit 1
fi
exec '${real.replace(/'/g, `'\\''`)}' "$@"
`,
    { mode: 0o755 }
  )
  return {
    counterFile,
    env: { ...process.env, PATH: `${shimRoot}:${process.env.PATH ?? ''}` }
  }
}

export function listDeployhubTempNames(serverRoot: string): string[] {
  if (!existsSync(serverRoot)) return []
  return readdirSync(serverRoot).filter(
    (n) => n.startsWith('.deployhub-') && n !== DEPLOYHUB_SWAP_MARKER && n !== DEPLOYHUB_PREV_ASIDE
  )
}

/** Pack with 0644 files / 0755 dirs for permission assertions after extract. */
export function packTgzWithModes(cwd: string, archive: string, ...items: string[]) {
  const { spawnSync } = require('child_process') as typeof import('child_process')
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name)
      const st = statSync(abs)
      if (st.isDirectory()) {
        spawnSync('chmod', ['755', abs])
        walk(abs)
      } else if (st.isFile()) {
        spawnSync('chmod', ['644', abs])
      }
    }
  }
  for (const item of items) {
    const abs = join(cwd, item)
    if (existsSync(abs)) {
      const st = statSync(abs)
      if (st.isDirectory()) {
        spawnSync('chmod', ['755', abs])
        walk(abs)
      } else {
        spawnSync('chmod', ['644', abs])
      }
    }
  }
  const r = spawnSync('tar', ['-czf', archive, '-C', cwd, ...items], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(String(r.stderr))
}

export function modeOctal(filePath: string): number {
  return statSync(filePath).mode & 0o7777
}

/** Prepended inside `bash -lc` before npm in remote install scripts (exec tests). */
export function npmShimShellInit(shimDir: string): string {
  const q = shimDir.replace(/'/g, `'\\''`)
  return `export PATH='${q}':$PATH`
}

/** Combine multiple exec-test shim dirs into one PATH (order = precedence). */
export function mergeShimPathEnv(
  shimDirs: string[],
  base: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const prefix = shimDirs.filter(Boolean).join(':')
  const rest = base.PATH ?? process.env.PATH ?? ''
  return {
    ...base,
    PATH: prefix ? `${prefix}:${rest}` : rest
  }
}