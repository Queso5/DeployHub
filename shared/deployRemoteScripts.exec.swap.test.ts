import { spawnSync } from 'child_process'
import { createHash } from 'crypto'
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import {
  buildBackendInstallScript,
  buildFinalizeScript,
  buildFrontendInstallScript,
  DEPLOYHUB_PREV_ASIDE,
  quoteShellSingle,
  ROLLBACK_EXIT_NO_ASIDE
} from './deployRemoteScripts'
import { buildRollbackScript, parseInstallPlan } from './deploySwapScripts'
import {
  expectSnapshotsEqual,
  makeFailingShim,
  makeSignalMvShim,
  mergeShimPathEnv,
  modeOctal,
  packTgzWithModes,
  readShimCallCount,
  snapshotDir
} from './deployRemoteScripts.execHelpers'

const isWin = process.platform === 'win32'

function runBash(script: string, env: NodeJS.ProcessEnv = process.env): { status: number | null; out: string } {
  const r = spawnSync('bash', ['-c', script], { env, encoding: 'utf8' })
  return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }
}

function packTgz(cwd: string, archive: string, ...items: string[]) {
  packTgzWithModes(cwd, archive, ...items)
}

function seedBackend(root: string, tag: string) {
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'src', 'index.js'), `// ${tag}\n`)
  writeFileSync(join(root, 'package.json'), `{"name":"${tag}"}\n`)
  writeFileSync(join(root, 'package-lock.json'), `lock-${tag}\n`)
  writeFileSync(join(root, 'server.js'), `// ${tag}\n`)
}

describe.skipIf(isWin)('deploy swap scripts (bash)', () => {
  it('backend happy path: aside until finalize, no .old', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-swap-be-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD')
    seedBackend(stage, 'NEW')
    const arc = join(work, 'b.tgz')
    packTgz(stage, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
    const script = buildBackendInstallScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      tmpArchive: arc
    })
    const run = runBash(script)
    expect(run.status).toBe(0)
    expect(run.out).toContain('PLAN:src:1:d')
    expect(readFileSync(join(server, 'src', 'index.js'), 'utf8')).toContain('NEW')
    expect(existsSync(join(server, DEPLOYHUB_PREV_ASIDE, 'src'))).toBe(true)
    expect(existsSync(join(server, 'src.old'))).toBe(false)
    const fin = runBash(buildFinalizeScript(server))
    expect(fin.status).toBe(0)
    expect(existsSync(join(server, DEPLOYHUB_PREV_ASIDE))).toBe(false)
    expect(modeOctal(join(server, 'src', 'index.js'))).toBe(0o644)
    rmSync(work, { recursive: true, force: true })
  })

  it('frontend happy path: dist live, aside until finalize', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-swap-fe-'))
    const srv = join(work, 'srv')
    const stg = join(work, 'stage')
    mkdirSync(join(srv, 'dist'), { recursive: true })
    writeFileSync(join(srv, 'dist', 'index.html'), 'OLD\n')
    mkdirSync(join(stg, 'dist'), { recursive: true })
    writeFileSync(join(stg, 'dist', 'index.html'), 'NEW\n')
    const arc = join(work, 'f.tgz')
    packTgz(stg, arc, 'dist')
    const run = runBash(
      buildFrontendInstallScript({
        target: srv,
        tmpArchive: arc,
        items: [{ name: 'dist', kind: 'dir' }],
        archiveDirs: ['dist'],
        archiveFiles: []
      })
    )
    expect(run.status).toBe(0)
    expect(readFileSync(join(srv, 'dist', 'index.html'), 'utf8')).toBe('NEW\n')
    expect(existsSync(join(srv, DEPLOYHUB_PREV_ASIDE, 'dist'))).toBe(true)
    runBash(buildFinalizeScript(srv))
    expect(existsSync(join(srv, DEPLOYHUB_PREV_ASIDE))).toBe(false)
    rmSync(work, { recursive: true, force: true })
  })

  it('first deploy when live tree is empty', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-swap-first-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    seedBackend(stage, 'NEW')
    const arc = join(work, 'b.tgz')
    packTgz(stage, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
    const run = runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: arc
      })
    )
    expect(run.status).toBe(0)
    expect(run.out).toContain('PLAN:src:0:d')
    expect(readFileSync(join(server, 'src', 'index.js'), 'utf8')).toContain('NEW')
    rmSync(work, { recursive: true, force: true })
  })

  it('backend mv failure sweep restores live tree', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-swap-mv-be-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD')
    const before = snapshotDir(server)
    seedBackend(stage, 'NEW')
    const arc = join(work, 'b.tgz')
    packTgz(stage, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
    const countShim = makeFailingShim(join(work, 'mvcount'), 'mv', null)
    runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: arc
      }),
      mergeShimPathEnv([join(work, 'mvcount')])
    )
    const K = readShimCallCount(countShim.counterFile)
    expect(K).toBeGreaterThan(0)
    for (let n = 1; n <= K; n++) {
      const w2 = mkdtempSync(join(tmpdir(), `dh-swap-mv-be-${n}-`))
      const s2 = join(w2, 'server')
      const g2 = join(w2, 'stage')
      mkdirSync(s2, { recursive: true })
      seedBackend(s2, 'OLD')
      const snap = snapshotDir(s2)
      seedBackend(g2, 'NEW')
      const arc2 = join(w2, 'b.tgz')
      packTgz(g2, arc2, 'src', 'package.json', 'package-lock.json', 'server.js')
      makeFailingShim(join(w2, 'mvshim'), 'mv', n)
      const failRun = runBash(
        buildBackendInstallScript({
          target: s2,
          sourceFolder: 'src',
          rootFiles: ['package.json', 'package-lock.json', 'server.js'],
          tmpArchive: arc2
        }),
        mergeShimPathEnv([join(w2, 'mvshim')])
      )
      expect(failRun.status).not.toBe(0)
      expectSnapshotsEqual(snapshotDir(s2), snap, {
        scriptName: 'buildBackendInstallScript',
        injectedCommand: 'mv',
        n,
        k: K,
        exitCode: failRun.status,
        runOutput: failRun.out,
        serverDir: s2
      })
      rmSync(w2, { recursive: true, force: true })
    }
    void before
    rmSync(work, { recursive: true, force: true })
  })

  it('frontend preserves live dist when aside mv fails', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-swap-fe-aside-'))
    const srv = join(work, 'srv')
    const stg = join(work, 'stage')
    mkdirSync(join(srv, 'dist'), { recursive: true })
    writeFileSync(join(srv, 'dist', 'index.html'), 'LIVE\n')
    mkdirSync(join(stg, 'dist'), { recursive: true })
    writeFileSync(join(stg, 'dist', 'index.html'), 'NEW\n')
    const arc = join(work, 'f.tgz')
    packTgz(stg, arc, 'dist')
    const countShim = makeFailingShim(join(work, 'mvcount'), 'mv', null)
    runBash(
      buildFrontendInstallScript({
        target: srv,
        tmpArchive: arc,
        items: [{ name: 'dist', kind: 'dir' }],
        archiveDirs: ['dist'],
        archiveFiles: []
      }),
      mergeShimPathEnv([join(work, 'mvcount')])
    )
    const asideFailN = 1
    const failShim = makeFailingShim(join(work, 'mvfail'), 'mv', asideFailN)
    const run = runBash(
      buildFrontendInstallScript({
        target: srv,
        tmpArchive: arc,
        items: [{ name: 'dist', kind: 'dir' }],
        archiveDirs: ['dist'],
        archiveFiles: []
      }),
      mergeShimPathEnv([join(work, 'mvfail')])
    )
    expect(run.status).not.toBe(0)
    expect(readFileSync(join(srv, 'dist', 'index.html'), 'utf8')).toBe('LIVE\n')
    void countShim
    void failShim
    rmSync(work, { recursive: true, force: true })
  })

  it('frontend mv failure sweep restores tree', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-swap-mv-fe-'))
    const srv = join(work, 'srv')
    const stg = join(work, 'stage')
    mkdirSync(join(srv, 'dist'), { recursive: true })
    writeFileSync(join(srv, 'dist', 'index.html'), 'OLD\n')
    const snap = snapshotDir(srv)
    mkdirSync(join(stg, 'dist'), { recursive: true })
    writeFileSync(join(stg, 'dist', 'index.html'), 'NEW\n')
    const arc = join(work, 'f.tgz')
    packTgz(stg, arc, 'dist')
    const countShim = makeFailingShim(join(work, 'mvcount'), 'mv', null)
    runBash(
      buildFrontendInstallScript({
        target: srv,
        tmpArchive: arc,
        items: [{ name: 'dist', kind: 'dir' }],
        archiveDirs: ['dist'],
        archiveFiles: []
      }),
      mergeShimPathEnv([join(work, 'mvcount')])
    )
    const K = readShimCallCount(countShim.counterFile)
    for (let n = 1; n <= K; n++) {
      const w2 = mkdtempSync(join(tmpdir(), `dh-swap-mv-fe-${n}-`))
      const s2 = join(w2, 'srv')
      const g2 = join(w2, 'stage')
      mkdirSync(join(s2, 'dist'), { recursive: true })
      writeFileSync(join(s2, 'dist', 'index.html'), 'OLD\n')
      const snap2 = snapshotDir(s2)
      mkdirSync(join(g2, 'dist'), { recursive: true })
      writeFileSync(join(g2, 'dist', 'index.html'), 'NEW\n')
      const arc2 = join(w2, 'f2.tgz')
      packTgz(g2, arc2, 'dist')
      makeFailingShim(join(w2, 'mvshim'), 'mv', n)
      const failRun = runBash(
        buildFrontendInstallScript({
          target: s2,
          tmpArchive: arc2,
          items: [{ name: 'dist', kind: 'dir' }],
          archiveDirs: ['dist'],
          archiveFiles: []
        }),
        mergeShimPathEnv([join(w2, 'mvshim')])
      )
      expect(failRun.status).not.toBe(0)
      expectSnapshotsEqual(snapshotDir(s2), snap2, {
        scriptName: 'buildFrontendInstallScript',
        injectedCommand: 'mv',
        n,
        k: K,
        exitCode: failRun.status,
        runOutput: failRun.out,
        serverDir: s2
      })
      rmSync(w2, { recursive: true, force: true })
    }
    void snap
    rmSync(work, { recursive: true, force: true })
  })

  it('SIGTERM during backend swap restores tree', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-swap-sig-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD')
    const before = snapshotDir(server)
    seedBackend(stage, 'NEW')
    const arc = join(work, 'b.tgz')
    packTgz(stage, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
    const sig = makeSignalMvShim(join(work, 'sig'), 2)
    const run = runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: arc
      }),
      sig.env
    )
    expect(run.status).not.toBe(0)
    expectSnapshotsEqual(snapshotDir(server), before, {
      scriptName: 'buildBackendInstallScript',
      injectedCommand: 'mv+SIGTERM',
      exitCode: run.status,
      runOutput: run.out,
      serverDir: server
    })
    rmSync(work, { recursive: true, force: true })
  })

  it('aborts when leftover aside exists', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-swap-left-'))
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    mkdirSync(join(server, DEPLOYHUB_PREV_ASIDE))
    writeFileSync(join(server, DEPLOYHUB_PREV_ASIDE, 'note'), 'stale\n')
    const before = snapshotDir(server)
    seedBackend(stage, 'NEW')
    const arc = join(work, 'b.tgz')
    packTgz(stage, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
    const run = runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json', 'package-lock.json', 'server.js'],
        tmpArchive: arc
      })
    )
    expect(run.status).not.toBe(0)
    expect(run.out).toContain('previous deploy did not finish')
    expectSnapshotsEqual(snapshotDir(server), before, {
      scriptName: 'buildBackendInstallScript',
      fixture: 'leftover-aside',
      exitCode: run.status,
      runOutput: run.out,
      serverDir: server
    })
    rmSync(work, { recursive: true, force: true })
  })

  it('rollback from synthetic aside and exit 3 without aside', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-swap-rb-'))
    const server = join(work, 'server')
    mkdirSync(join(server, 'src'), { recursive: true })
    writeFileSync(join(server, 'src', 'index.js'), 'live\n')
    mkdirSync(join(server, DEPLOYHUB_PREV_ASIDE, 'src'), { recursive: true })
    writeFileSync(join(server, DEPLOYHUB_PREV_ASIDE, 'src', 'index.js'), 'prev\n')
    const plan = parseInstallPlan('PLAN:src:1:d\nPLAN:package.json:0:f\n')
    const run = runBash(buildRollbackScript(server, plan))
    expect(run.status).toBe(0)
    expect(readFileSync(join(server, 'src', 'index.js'), 'utf8')).toBe('prev\n')
    rmSync(work, { recursive: true, force: true })
    const empty = mkdtempSync(join(tmpdir(), 'dh-swap-rb3-'))
    const run3 = runBash(buildRollbackScript(empty, plan))
    expect(run3.status).toBe(ROLLBACK_EXIT_NO_ASIDE)
    rmSync(empty, { recursive: true, force: true })
  })

  it('finalize rejects paths outside base', () => {
    const run = runBash(buildFinalizeScript('/'))
    expect(run.status).not.toBe(0)
  })

  it('quotes hostile paths', () => {
    const hostile = `/tmp/dh hostile ${createHash('sha256').update('x').digest('hex').slice(0, 8)}`
    const script = buildFrontendInstallScript({
      target: hostile,
      tmpArchive: '/tmp/x t.tgz',
      items: [{ name: 'dist', kind: 'dir' }],
      archiveDirs: ['dist'],
      archiveFiles: []
    })
    expect(script).toContain(quoteShellSingle(hostile))
  })
})