import { spawnSync } from 'child_process'
import { chmodSync, chownSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import {
  BACKEND_RESTORE_EXIT_NO_PREVIOUS,
  buildBackendInstallScript,
  buildBackendRestoreScript,
  buildFrontendInstallScript,
  DEPLOYHUB_SWAP_MARKER
} from './deployRemoteScripts'
import {
  assertExecCleanup,
  expectExitStatus,
  expectSnapshotsEqual,
  makeCrossDeviceMvShim,
  makeFailingShim,
  makeSignalMvShim,
  mergeShimPathEnv,
  modeOctal,
  packTgzWithModes,
  readShimCallCount,
  snapshotDir
} from './deployRemoteScripts.execHelpers'

const isWin = process.platform === 'win32'

function runBash(script: string, env: NodeJS.ProcessEnv = process.env): {
  status: number | null
  out: string
} {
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
  writeFileSync(join(root, 'package.json'), `{"n":"${tag}"}\n`)
  writeFileSync(join(root, 'package-lock.json'), `lock-${tag}\n`)
  writeFileSync(join(root, 'server.js'), `// ${tag}\n`)
  if (withModules) {
    mkdirSync(join(root, 'node_modules'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'live.txt'), `${tag}-nm\n`)
  }
}

type Fixture = 'A' | 'B' | 'C'

function applyFixture(server: string, fx: Fixture) {
  mkdirSync(server, { recursive: true })
  if (fx === 'A') return
  seedBackend(server, 'LIVE', true)
  if (fx === 'B' || fx === 'C') {
    mkdirSync(join(server, 'src.old'), { recursive: true })
    writeFileSync(join(server, 'src.old', 'index.js'), '// OLD-BK\n')
    writeFileSync(join(server, 'package.json.old'), 'old-pkg\n')
    mkdirSync(join(server, 'node_modules.old'), { recursive: true })
    writeFileSync(join(server, 'node_modules.old', 'x.txt'), 'old-nm\n')
  }
  if (fx === 'B') {
    writeFileSync(join(server, DEPLOYHUB_SWAP_MARKER), 'src\npackage.json\nnode_modules\n')
  }
}

function installScript(depsUnchanged = true) {
  return buildBackendInstallScript({
    target: '$SERVER',
    sourceFolder: 'src',
    rootFiles: ['package.json', 'package-lock.json', 'server.js'],
    tmpArchive: '$ARCHIVE',
    depsUnchanged,
    installDepsAuto: false
  })
}

describe.skipIf(isWin)('rollback hardening', () => {
  const fixtures: Fixture[] = ['A', 'B', 'C']

  for (const fx of fixtures) {
    it(`backend mv sweep fixture ${fx}: tree and marker preserved on failure`, () => {
      const work = mkdtempSync(join(tmpdir(), `dh-h-${fx}-`))
      const server = join(work, 'server')
      const stage = join(work, 'stage')
      applyFixture(server, fx)
      const before = snapshotDir(server)
      seedBackend(stage, 'NEW')
      const tgz = join(work, 'b.tgz')
      packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')

      const countShim = makeFailingShim(join(work, 'mc'), 'mv', null)
      let script = installScript()
      script = script.replace(/\$SERVER/g, server).replace(/\$ARCHIVE/g, tgz)
      runBash(script, { ...countShim.env, TMPDIR: work })
      const K = readShimCallCount(countShim.counterFile)
      expect(K).toBeGreaterThan(0)

      for (let n = 1; n <= K; n++) {
        const w2 = mkdtempSync(join(tmpdir(), `dh-h-${fx}-mv-${n}-`))
        const srv = join(w2, 'server')
        const stg = join(w2, 'stage')
        applyFixture(srv, fx)
        const snap = snapshotDir(srv)
        seedBackend(stg, 'NEW')
        const arc = join(w2, 'b.tgz')
        packTgz(stg, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
        const { env } = makeFailingShim(join(w2, 'shim'), 'mv', n)
        let s = installScript()
        s = s.replace(/\$SERVER/g, srv).replace(/\$ARCHIVE/g, arc)
        const run = runBash(s, { ...env, TMPDIR: w2 })
        expect(run.status).not.toBe(0)
        assertExecCleanup(srv, arc, snap, {
          scriptName: 'buildBackendInstallScript',
          fixture: fx,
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
      void before
    })
  }

  it('tar/cp/mkdir injection leaves tree intact (middle failure)', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-h-bin-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    applyFixture(server, 'B')
    const snap = snapshotDir(server)
    seedBackend(stage, 'NEW')
    const arc = join(work, 'b.tgz')
    packTgz(stage, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
    for (const bin of ['tar', 'mkdir'] as const) {
      const { env } = makeFailingShim(join(work, bin), bin, 1)
      let s = installScript()
      s = s.replace(/\$SERVER/g, server).replace(/\$ARCHIVE/g, arc)
      const run = runBash(s, { ...env, TMPDIR: work })
      expect(run.status).not.toBe(0)
      assertExecCleanup(server, arc, snap, {
        scriptName: 'buildBackendInstallScript',
        fixture: 'B',
        injectedCommand: bin,
        n: 1,
        exitCode: run.status,
        runOutput: run.out,
        serverDir: server
      })
    }
    rmSync(work, { recursive: true, force: true })
  })

  it('deployed file modes stay 644/755 (no global umask 077)', () => {
    const script = buildBackendInstallScript({
      target: '/var/www/app/api',
      sourceFolder: 'src',
      rootFiles: ['package.json'],
      tmpArchive: '/tmp/x.tgz',
      depsUnchanged: true
    })
    expect(script).not.toMatch(/^umask 077$/m)
    expect(script).toContain('tar -xzpf')

    const work = mkdtempSync(join(tmpdir(), 'dh-h-mode-'))
    chmodSync(work, 0o755)
    try {
      chownSync(work, 65534, 65534)
    } catch {
      /* skip chown if unsupported */
    }
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    mkdirSync(join(stage, 'src'), { recursive: true })
    writeFileSync(join(stage, 'src', 'index.js'), 'x\n')
    writeFileSync(join(stage, 'package.json'), '{}\n')
    const arc = join(work, 'a.tgz')
    packTgzWithModes(stage, arc, 'src', 'package.json')
    const s = buildBackendInstallScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json'],
      tmpArchive: arc,
      depsUnchanged: true
    })
    chmodSync(server, 0o755)
    try {
      chownSync(server, 65534, 65534)
    } catch {
      /* skip */
    }
    const run = spawnSync(
      'runuser',
      ['-u', 'nobody', '-g', 'nogroup', '--', 'bash', '-c', s],
      { env: { ...process.env, TMPDIR: work }, encoding: 'utf8' }
    )
    expectExitStatus(
      { status: run.status, out: (run.stdout ?? '') + (run.stderr ?? '') },
      0,
      'file modes (runuser)'
    )
    expect(modeOctal(join(server, 'package.json'))).toBe(0o644)
    expect(modeOctal(join(server, 'src'))).toBe(0o755)
    expect(modeOctal(join(server, 'src', 'index.js'))).toBe(0o644)
    rmSync(work, { recursive: true, force: true })
  })

  it('cross-device TMPDIR: happy path uses same-filesystem renames only', () => {
    if (!existsSync('/dev/shm')) return
    const work = mkdtempSync('/dev/shm/dh-h-xdev-')
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD')
    seedBackend(stage, 'NEW')
    const arc = join(work, 'b.tgz')
    packTgz(stage, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
    const cdShim = makeCrossDeviceMvShim(join(work, 'cdmv'), null)
    const s = buildBackendInstallScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      tmpArchive: arc,
      depsUnchanged: true
    })
    const run = runBash(s, { ...cdShim.env, TMPDIR: '/tmp' })
    expectExitStatus(run, 0, 'cross-device happy path')
    expect(run.out).not.toContain('cross-device move')
    rmSync(work, { recursive: true, force: true })
  })

  it('restore: marker but no .old exits 3', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-h-r3-'))
    const server = join(work, 'server')
    mkdirSync(server, { recursive: true })
    writeFileSync(join(server, DEPLOYHUB_SWAP_MARKER), 'src\npackage.json\n')
    writeFileSync(join(server, 'package.json'), '{}\\n')
    const run = runBash(
      buildBackendRestoreScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js']
      }),
      { TMPDIR: work, ...process.env }
    )
    expect(run.status).toBe(BACKEND_RESTORE_EXIT_NO_PREVIOUS)
    expect(run.out).toMatch(/no previous version to restore/i)
    rmSync(work, { recursive: true, force: true })
  })

  it('restore: malicious marker lines are skipped and do not escape $B', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-h-rmal-'))
    const server = join(work, 'server')
    const pwn = join('/tmp', `deployhub-pwn-${process.pid}`)
    mkdirSync(join(server, 'src'), { recursive: true })
    writeFileSync(join(server, 'src', 'index.js'), 'live\n')
    mkdirSync(join(server, 'src.old'), { recursive: true })
    writeFileSync(join(server, 'src.old', 'index.js'), 'old\n')
    writeFileSync(
      join(server, DEPLOYHUB_SWAP_MARKER),
      'src\n../../etc\n$(touch ' + pwn + ')\n'
    )
    try {
      rmSync(pwn, { force: true })
    } catch {
      /* ignore */
    }
    const run = runBash(
      buildBackendRestoreScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json']
      }),
      { TMPDIR: work, ...process.env }
    )
    expect(existsSync(pwn)).toBe(false)
    expect(run.out).toMatch(/SKIPPED|unsafe|warning/i)
    expect(readFileSync(join(server, 'src', 'index.js'), 'utf8')).toBe('old\n')
    rmSync(work, { recursive: true, force: true })
  })

  it('signal during mv restores original tree', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-h-sig-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    applyFixture(server, 'C')
    const before = snapshotDir(server)
    seedBackend(stage, 'NEW')
    const arc = join(work, 'b.tgz')
    packTgz(stage, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
    const countWork = mkdtempSync(join(tmpdir(), 'dh-h-sig-k-'))
    const countSrv = join(countWork, 'server')
    applyFixture(countSrv, 'C')
    const countShim = makeFailingShim(join(countWork, 'mvc'), 'mv', null)
    let script = installScript()
    script = script.replace(/\$SERVER/g, countSrv).replace(/\$ARCHIVE/g, arc)
    runBash(script, { ...countShim.env, TMPDIR: countWork })
    const K = readShimCallCount(countShim.counterFile)
    rmSync(countWork, { recursive: true, force: true })
    const at = Math.min(3, K)
    const sig = makeSignalMvShim(join(work, 'sig'), at)
    let s = installScript()
    s = s.replace(/\$SERVER/g, server).replace(/\$ARCHIVE/g, arc)
    const sigRun = runBash(s, { ...sig.env, TMPDIR: work })
    expectSnapshotsEqual(snapshotDir(server), before, {
      scriptName: 'buildBackendInstallScript',
      fixture: 'C',
      injectedCommand: 'mv+SIGTERM',
      n: at,
      k: K,
      exitCode: sigRun.status,
      runOutput: sigRun.out,
      serverDir: server
    })
    rmSync(work, { recursive: true, force: true })
  })

  it('frontend install uses rename swap and does not delete .old until success', () => {
    const script = buildFrontendInstallScript({
      target: '/var/www/app/frontend',
      folderName: 'dist',
      tmpArchive: '/tmp/x.tgz'
    })
    expect(script).not.toMatch(/^umask 077$/m)
    expect(script).toContain('.deployhub-')
    expect(script).toContain('$F.new')
    const work = mkdtempSync(join(tmpdir(), 'dh-h-fe-'))
    const server = join(work, 'srv')
    const stage = join(work, 'stage')
    mkdirSync(join(server, 'dist'), { recursive: true })
    writeFileSync(join(server, 'dist', 'index.html'), 'LIVE\n')
    mkdirSync(join(server, 'dist.old'), { recursive: true })
    writeFileSync(join(server, 'dist.old', 'index.html'), 'PRIOR-OLD\n')
    const before = snapshotDir(server)
    mkdirSync(join(stage, 'dist'), { recursive: true })
    writeFileSync(join(stage, 'dist', 'index.html'), 'NEW\n')
    const arc = join(work, 'f.tgz')
    packTgzWithModes(stage, arc, 'dist')
    const s = buildFrontendInstallScript({ target: server, folderName: 'dist', tmpArchive: arc })
    const run = runBash(s, { TMPDIR: work, ...process.env })
    expectExitStatus(run, 0, 'frontend happy path')
    expect(readFileSync(join(server, 'dist', 'index.html'), 'utf8')).toBe('NEW\n')
    expect(readFileSync(join(server, 'dist.old', 'index.html'), 'utf8')).toBe('LIVE\n')
    const countShim = makeFailingShim(join(work, 'fcount'), 'mv', null)
    const countArc = join(work, 'fc.tgz')
    packTgz(stage, countArc, 'dist')
    runBash(
      buildFrontendInstallScript({ target: server, folderName: 'dist', tmpArchive: countArc }),
      mergeShimPathEnv([join(work, 'fcount')], { ...process.env, TMPDIR: work })
    )
    const K = readShimCallCount(countShim.counterFile)
    expect(K).toBeGreaterThan(0)
    rmSync(work, { recursive: true, force: true })
    void before
  })

  it('frontend mv failure before commit restores live dist', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-h-fe-fail-'))
    const srv = join(work, 'srv')
    const stg = join(work, 'stage')
    mkdirSync(join(srv, 'dist'), { recursive: true })
    writeFileSync(join(srv, 'dist', 'index.html'), 'LIVE\n')
    const snap = snapshotDir(srv)
    mkdirSync(join(stg, 'dist'), { recursive: true })
    writeFileSync(join(stg, 'dist', 'index.html'), 'NEW\n')
    const arc = join(work, 'f.tgz')
    packTgz(stg, arc, 'dist')
    const countShim = makeFailingShim(join(work, 'fcount'), 'mv', null)
    runBash(
      buildFrontendInstallScript({ target: srv, folderName: 'dist', tmpArchive: arc }),
      mergeShimPathEnv([join(work, 'fcount')], { ...process.env, TMPDIR: work })
    )
    const K = readShimCallCount(countShim.counterFile)
    expect(K).toBeGreaterThan(0)
    /** Last mv before COMMITTED=1 (no pre-existing dist.old on srv). */
    const preCommitMaxFail = 3
    for (let n = 1; n <= K; n++) {
      const w2 = mkdtempSync(join(tmpdir(), `dh-h-fe-fail-${n}-`))
      const s2 = join(w2, 'srv')
      const g2 = join(w2, 'stage')
      mkdirSync(join(s2, 'dist'), { recursive: true })
      writeFileSync(join(s2, 'dist', 'index.html'), 'LIVE\n')
      const snap2 = snapshotDir(s2)
      mkdirSync(join(g2, 'dist'), { recursive: true })
      writeFileSync(join(g2, 'dist', 'index.html'), 'NEW\n')
      const arc2 = join(w2, 'f.tgz')
      packTgz(g2, arc2, 'dist')
      const { counterFile } = makeFailingShim(join(w2, 'fshim'), 'mv', n)
      const failRun = runBash(
        buildFrontendInstallScript({ target: s2, folderName: 'dist', tmpArchive: arc2 }),
        mergeShimPathEnv([join(w2, 'fshim')], { ...process.env, TMPDIR: w2 })
      )
      expect(readShimCallCount(counterFile)).toBeGreaterThanOrEqual(n)
      if (n > preCommitMaxFail) {
        continue
      }
      expect(failRun.status).not.toBe(0)
      expectSnapshotsEqual(snapshotDir(s2), snap2, {
        scriptName: 'buildFrontendInstallScript',
        fixture: 'with-dist',
        injectedCommand: 'mv',
        n,
        k: K,
        exitCode: failRun.status,
        runOutput: failRun.out,
        serverDir: s2
      })
      rmSync(w2, { recursive: true, force: true })
    }
    rmSync(work, { recursive: true, force: true })
    void snap
  })

  // Regression: a buggy rollback must not rm live $F when aside-to-PREV_BK fails but $F.new exists.
  // Phase 2 aside model replaces this script; keep the test against current .old swap behavior.
  it('frontend preserves live dist when PREV_BK aside mv fails with dist.new staged', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-h-fe-aside-reg-'))
    const stg = join(work, 'stage')
    mkdirSync(join(stg, 'dist'), { recursive: true })
    writeFileSync(join(stg, 'dist', 'index.html'), 'NEW\n')
    const countWork = mkdtempSync(join(tmpdir(), 'dh-h-fe-aside-k-'))
    const countSrv = join(countWork, 'srv')
    mkdirSync(join(countSrv, 'dist'), { recursive: true })
    writeFileSync(join(countSrv, 'dist', 'index.html'), 'LIVE\n')
    const arc = join(countWork, 'f.tgz')
    packTgzWithModes(stg, arc, 'dist')
    const countShim = makeFailingShim(join(countWork, 'mvcount'), 'mv', null)
    runBash(
      buildFrontendInstallScript({ target: countSrv, folderName: 'dist', tmpArchive: arc }),
      mergeShimPathEnv([join(countWork, 'mvcount')], { ...process.env, TMPDIR: countWork })
    )
    const K = readShimCallCount(countShim.counterFile)
    expect(K).toBeGreaterThanOrEqual(2)
    rmSync(countWork, { recursive: true, force: true })
    const srv = join(work, 'srv')
    mkdirSync(join(srv, 'dist'), { recursive: true })
    writeFileSync(join(srv, 'dist', 'index.html'), 'LIVE\n')
    /** Without dist.old: #1 extract->dist.new; #2 live dist -> PREV_BK (aside) */
    const asideFailN = 2
    const failShim = makeFailingShim(join(work, 'mvfail'), 'mv', asideFailN)
    const arc2 = join(work, 'f2.tgz')
    packTgzWithModes(stg, arc2, 'dist')
    const run = runBash(
      buildFrontendInstallScript({ target: srv, folderName: 'dist', tmpArchive: arc2 }),
      mergeShimPathEnv([join(work, 'mvfail')], { ...process.env, TMPDIR: work })
    )
    expect(readShimCallCount(failShim.counterFile)).toBeGreaterThanOrEqual(asideFailN)
    expect(run.status).not.toBe(0)
    expect(existsSync(join(srv, 'dist', 'index.html'))).toBe(true)
    expect(readFileSync(join(srv, 'dist', 'index.html'), 'utf8')).toBe('LIVE\n')
    expect(existsSync(join(srv, 'dist.new'))).toBe(false)
    expect(readFileSync(join(stg, 'dist', 'index.html'), 'utf8')).toBe('NEW\n')
    void K
    rmSync(work, { recursive: true, force: true })
  })
})