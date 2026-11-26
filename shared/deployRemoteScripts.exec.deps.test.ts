import { spawnSync } from 'child_process'
import { mkdtempSync, mkdirSync, readFileSync, existsSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import {
  BACKEND_RESTORE_EXIT_NO_PREVIOUS,
  buildBackendInstallScript,
  buildBackendRestoreScript,
  DEPLOYHUB_DEPS_STAGING_DIR,
  DEPLOYHUB_SWAP_MARKER
} from './deployRemoteScripts'
import {
  expectExitStatus,
  expectSnapshotsEqual,
  makeFailingShim,
  mergeShimPathEnv,
  npmShimShellInit,
  readShimCallCount,
  snapshotDir
} from './deployRemoteScripts.execHelpers'

const isWin = process.platform === 'win32'

function runBash(script: string, env: NodeJS.ProcessEnv): { status: number | null; out: string } {
  const r = spawnSync('bash', ['-c', script], { env, encoding: 'utf8' })
  return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }
}

function packTgz(cwd: string, archive: string, ...items: string[]) {
  const r = spawnSync('tar', ['-czf', archive, '-C', cwd, ...items], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(String(r.stderr))
}

function seedBackend(root: string, tag: string, withModules = false) {
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'src', 'index.js'), `// ${tag}\n`)
  writeFileSync(join(root, 'package.json'), `{"name":"${tag}"}\n`)
  writeFileSync(join(root, 'package-lock.json'), `lock-${tag}\n`)
  writeFileSync(join(root, 'server.js'), `// ${tag}\n`)
  if (withModules) {
    mkdirSync(join(root, 'node_modules'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'live.txt'), `${tag}-modules\n`)
  }
}

function makeNpmShim(
  shimRoot: string,
  mode: 'ok' | 'fail'
): { env: NodeJS.ProcessEnv; npmrcTouched: string; callLog: string; shellInit: string } {
  mkdirSync(shimRoot, { recursive: true })
  const npmrcTouched = join(shimRoot, 'saw-npmrc')
  const callLog = join(shimRoot, 'npm.calls.log')
  const shellInit = npmShimShellInit(shimRoot)
  const npm = join(shimRoot, 'npm')
  const body =
    mode === 'fail'
      ? `echo "$*" >> '${callLog.replace(/'/g, `'\\''`)}'; echo simulated npm failure >&2; exit 1`
      : [
          `echo "$*" >> '${callLog.replace(/'/g, `'\\''`)}'`,
          'mkdir -p node_modules',
          'echo "shim" > node_modules/.marker',
          `[ -f .npmrc ] && touch '${npmrcTouched.replace(/'/g, `'\\''`)}'`,
          'exit 0'
        ].join('\n')
  writeFileSync(
    npm,
    `#!/usr/bin/env bash
set -e
${body}
`,
    { mode: 0o755 }
  )
  return {
    npmrcTouched,
    callLog,
    shellInit,
    env: { ...process.env, PATH: `${shimRoot}:${process.env.PATH ?? ''}` }
  }
}

function makeDfLowSpaceShim(shimRoot: string): NodeJS.ProcessEnv {
  mkdirSync(shimRoot, { recursive: true })
  const real = spawnSync('bash', ['-c', 'command -v df'], { encoding: 'utf8' }).stdout.trim()
  const df = join(shimRoot, 'df')
  writeFileSync(
    df,
    `#!/usr/bin/env bash
if [ "$1" = "-Pk" ]; then
  echo "Filesystem 1024-blocks Used Available Use% Mounted"
  echo "dummy 10000000 9999999 1024 99% $2"
  exit 0
fi
exec '${real.replace(/'/g, `'\\''`)}' "$@"
`,
    { mode: 0o755 }
  )
  return { ...process.env, PATH: `${shimRoot}:${process.env.PATH ?? ''}` }
}

describe.skipIf(isWin)('staged deps + node_modules (bash)', () => {
  it('auto happy path swaps node_modules and writes marker', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-deps-ok-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    const shim = makeNpmShim(join(work, 'bin'), 'ok')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD', true)
    seedBackend(stage, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')

    const run = runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: tgz,
        installDepsAuto: true,
        hasLockFile: true,
        npmShellInit: shim.shellInit
      }),
      { ...shim.env, TMPDIR: work }
    )
    expectExitStatus(run, 0, 'auto happy path deps')
    expect(readFileSync(shim.callLog, 'utf8')).toMatch(/ci|install/)
    expect(readFileSync(join(server, 'node_modules', '.marker'), 'utf8')).toBe('shim\n')
    expect(readFileSync(join(server, 'node_modules.old', 'live.txt'), 'utf8')).toContain('OLD-modules')
    expect(existsSync(join(server, DEPLOYHUB_DEPS_STAGING_DIR))).toBe(false)
    const marker = readFileSync(join(server, DEPLOYHUB_SWAP_MARKER), 'utf8')
    expect(marker.split('\n').filter(Boolean)).toContain('node_modules')
    rmSync(work, { recursive: true, force: true })
  })

  it('auto npm failure leaves live tree unchanged', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-deps-fail-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    const shim = makeNpmShim(join(work, 'bin'), 'fail')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD', true)
    const before = snapshotDir(server)
    seedBackend(stage, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')

    const run = runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: tgz,
        installDepsAuto: true,
        hasLockFile: true,
        npmShellInit: shim.shellInit
      }),
      { ...shim.env, TMPDIR: work }
    )
    expect(run.status).not.toBe(0)
    expect(run.out).toContain('live version untouched')
    expect(existsSync(shim.callLog)).toBe(true)
    expectSnapshotsEqual(snapshotDir(server), before, {
      scriptName: 'buildBackendInstallScript',
      injectedCommand: 'npm-fail',
      exitCode: run.status,
      runOutput: run.out,
      serverDir: server
    })
    expect(existsSync(join(server, DEPLOYHUB_DEPS_STAGING_DIR))).toBe(false)
    rmSync(work, { recursive: true, force: true })
  })

  it('deps unchanged removes stale node_modules.old', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-deps-unchanged-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD', true)
    mkdirSync(join(server, 'node_modules.old'), { recursive: true })
    writeFileSync(join(server, 'node_modules.old', 'stale.txt'), 'stale\n')
    seedBackend(stage, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')

    const run = runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: tgz,
        depsUnchanged: true
      }),
      { TMPDIR: work, ...process.env }
    )
    expectExitStatus(run, 0, 'auto happy path deps')
    expect(existsSync(join(server, 'node_modules.old'))).toBe(false)
    const marker = readFileSync(join(server, DEPLOYHUB_SWAP_MARKER), 'utf8')
    expect(marker).not.toContain('node_modules')
    rmSync(work, { recursive: true, force: true })
  })

  it('restore uses marker and restores node_modules only when listed', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-restore-marker-'))
    const server = join(work, 'server')
    mkdirSync(join(server, 'src'), { recursive: true })
    writeFileSync(join(server, 'src', 'index.js'), 'broken\n')
    mkdirSync(join(server, 'src.old'), { recursive: true })
    writeFileSync(join(server, 'src.old', 'index.js'), 'good\n')
    mkdirSync(join(server, 'node_modules'), { recursive: true })
    writeFileSync(join(server, 'node_modules', 'x'), 'new-deps\n')
    mkdirSync(join(server, 'node_modules.old'), { recursive: true })
    writeFileSync(join(server, 'node_modules.old', 'x'), 'old-deps\n')
    writeFileSync(join(server, DEPLOYHUB_SWAP_MARKER), 'src\nnode_modules\n')

    const run = runBash(
      buildBackendRestoreScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js']
      }),
      { TMPDIR: work, ...process.env }
    )
    expectExitStatus(run, 0, 'auto happy path deps')
    expect(run.out).toContain('RESTORED:node_modules')
    expect(readFileSync(join(server, 'node_modules', 'x'), 'utf8')).toBe('old-deps\n')
    rmSync(work, { recursive: true, force: true })
  })

  it('restore without marker falls back to code-only', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-restore-legacy-'))
    const server = join(work, 'server')
    mkdirSync(join(server, 'src'), { recursive: true })
    writeFileSync(join(server, 'src', 'index.js'), 'broken\n')
    mkdirSync(join(server, 'src.old'), { recursive: true })
    writeFileSync(join(server, 'src.old', 'index.js'), 'good\n')

    const run = runBash(
      buildBackendRestoreScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json']
      }),
      { TMPDIR: work, ...process.env }
    )
    expectExitStatus(run, 0, 'auto happy path deps')
    expect(run.out).toContain('node_modules not restored')
    rmSync(work, { recursive: true, force: true })
  })

  it('copies .npmrc into staging when present on server', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-npmrc-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    const shim = makeNpmShim(join(work, 'bin'), 'ok')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD', true)
    writeFileSync(join(server, '.npmrc'), 'registry=https://example.invalid/\n')
    seedBackend(stage, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')

    const run = runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: tgz,
        installDepsAuto: true,
        hasLockFile: true,
        npmShellInit: shim.shellInit
      }),
      { ...shim.env, TMPDIR: work }
    )
    expectExitStatus(run, 0, 'auto happy path deps')
    expect(readFileSync(shim.callLog, 'utf8')).toMatch(/ci|install/)
    expect(existsSync(shim.npmrcTouched)).toBe(true)
    rmSync(work, { recursive: true, force: true })
    void run
  })

  it('disk precheck fails before npm when space too low', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-df-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    const npmShim = makeNpmShim(join(work, 'bin'), 'ok')
    makeDfLowSpaceShim(join(work, 'dfbin'))
    const env = mergeShimPathEnv(
      [join(work, 'dfbin'), join(work, 'bin')],
      { ...process.env, TMPDIR: work }
    )
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD', true)
    const before = snapshotDir(server)
    seedBackend(stage, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')

    const run = runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: tgz,
        installDepsAuto: true,
        hasLockFile: true,
        npmShellInit: npmShim.shellInit
      }),
      env
    )
    expect(run.status).not.toBe(0)
    expect(run.out).toMatch(/insufficient disk space|live version untouched/i)
    expectSnapshotsEqual(snapshotDir(server), before, {
      scriptName: 'buildBackendInstallScript',
      injectedCommand: 'npm-fail',
      exitCode: run.status,
      runOutput: run.out,
      serverDir: server
    })
    expect(existsSync(npmShim.npmrcTouched)).toBe(false)
    rmSync(work, { recursive: true, force: true })
  })

  it('auto mv failure sweep restores node_modules and .old', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-auto-sweep-'))
    const npmShim = makeNpmShim(join(work, 'bin0'), 'ok')
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD', true)
    seedBackend(stage, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')
    const countShim = makeFailingShim(join(work, 'mvcount'), 'mv', null)
    runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: tgz,
        installDepsAuto: true,
        hasLockFile: true,
        npmShellInit: npmShim.shellInit
      }),
      mergeShimPathEnv([join(work, 'mvcount'), join(work, 'bin0')], { ...process.env, TMPDIR: work })
    )
    const K = readShimCallCount(countShim.counterFile)
    expect(K).toBeGreaterThan(3)

    for (let n = 1; n <= K; n++) {
      const w2 = mkdtempSync(join(tmpdir(), `dh-auto-mv-${n}-`))
      const srv = join(w2, 'server')
      const stg = join(w2, 'stage')
      const shimRoot = join(w2, 'shim')
      const npmOk = makeNpmShim(join(w2, 'npmshim'), 'ok')
      mkdirSync(srv, { recursive: true })
      seedBackend(srv, 'OLD', true)
      const snap = snapshotDir(srv)
      seedBackend(stg, 'NEW')
      const arc = join(w2, 'b.tgz')
      packTgz(stg, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
      const { counterFile } = makeFailingShim(shimRoot, 'mv', n)
      const run = runBash(
        buildBackendInstallScript({
          target: srv,
          sourceFolder: 'src',
          rootFiles: ['package.json', 'package-lock.json', 'server.js'],
          tmpArchive: arc,
          installDepsAuto: true,
          hasLockFile: true,
          npmShellInit: npmOk.shellInit
        }),
        mergeShimPathEnv([shimRoot, join(w2, 'npmshim')], { ...process.env, TMPDIR: w2 })
      )
      expect(readShimCallCount(counterFile)).toBeGreaterThanOrEqual(n)
      expect(run.status).not.toBe(0)
      expectSnapshotsEqual(snapshotDir(srv), snap, {
        scriptName: 'buildBackendInstallScript-auto',
        injectedCommand: 'mv',
        n,
        k: K,
        exitCode: run.status,
        runOutput: run.out,
        serverDir: srv
      })
      rmSync(w2, { recursive: true, force: true })
    }
    rmSync(work, { recursive: true, force: true })
  })

  it('without npmShellInit the npm shim is not invoked (negative control)', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-npm-nc-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    const shim = makeNpmShim(join(work, 'bin'), 'ok')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD', true)
    seedBackend(stage, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')
    runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: tgz,
        installDepsAuto: true,
        hasLockFile: true
      }),
      { ...shim.env, TMPDIR: work }
    )
    expect(existsSync(shim.callLog)).toBe(false)
    rmSync(work, { recursive: true, force: true })
  })

  it('first deploy restore still exits 3', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-first-'))
    const server = join(work, 'server')
    mkdirSync(server, { recursive: true })
    writeFileSync(join(server, 'package.json'), '{}\n')
    const run = runBash(
      buildBackendRestoreScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json']
      }),
      { TMPDIR: work, ...process.env }
    )
    expect(run.status).toBe(BACKEND_RESTORE_EXIT_NO_PREVIOUS)
    rmSync(work, { recursive: true, force: true })
  })
})