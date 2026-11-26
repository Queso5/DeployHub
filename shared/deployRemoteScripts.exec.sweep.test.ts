import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import {
  buildBackendInstallScript,
  buildFrontendInstallScript,
  DEPLOYHUB_SWAP_MARKER
} from './deployRemoteScripts'
import {
  assertExecCleanup,
  expectExitStatus,
  expectSnapshotsEqual,
  makeFailingShim,
  readShimCallCount,
  snapshotDir
} from './deployRemoteScripts.execHelpers'

const isWin = process.platform === 'win32'

function runBash(script: string, env: NodeJS.ProcessEnv): { status: number | null; out: string } {
  const { spawnSync } = require('child_process') as typeof import('child_process')
  const r = spawnSync('bash', ['-c', script], { env, encoding: 'utf8' })
  return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }
}

function packTgz(cwd: string, archive: string, ...items: string[]) {
  const { spawnSync } = require('child_process') as typeof import('child_process')
  const r = spawnSync('tar', ['-czf', archive, '-C', cwd, ...items], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(String(r.stderr))
}

function seedBackend(server: string, tag: string) {
  mkdirSync(join(server, 'src'), { recursive: true })
  writeFileSync(join(server, 'src', 'index.js'), `module.exports = '${tag}';\n`)
  writeFileSync(join(server, 'package.json'), `{"n":"${tag}"}\n`)
  writeFileSync(join(server, 'package-lock.json'), `lock-${tag}\n`)
  writeFileSync(join(server, 'server.js'), `// ${tag}\n`)
}

describe.skipIf(isWin)('mv/tar failure sweep', () => {
  it('happy path backend: no rollback stderr', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-sweep-'))
    const envBase = { ...process.env, TMPDIR: work }
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD')
    seedBackend(stage, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')
    const script = buildBackendInstallScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      tmpArchive: tgz,
      depsUnchanged: true
    })
    const run = runBash(script, envBase)
    expectExitStatus(run, 0, 'backend happy path sweep')
    expect(run.out).not.toContain('rolling back partial swap')
    rmSync(work, { recursive: true, force: true })
  })

  it('backend: sweep mv fail N=1..K restores tree', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-sweep-be-'))
    const envBase = { ...process.env, TMPDIR: work }
    const server = join(work, 'server')
    const stage = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD')
    writeFileSync(join(server, DEPLOYHUB_SWAP_MARKER), 'src\n')
    const before = snapshotDir(server, { ignore: ['.deployhub-deps-staging'] })
    const beforeOld = snapshotDir(join(server, 'src.old'), {}).length
    seedBackend(stage, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(stage, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')

    const countShim = makeFailingShim(join(work, 'shim-count'), 'mv', null)
    const script = buildBackendInstallScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      tmpArchive: tgz,
      depsUnchanged: true
    })
    runBash(script, { ...envBase, ...countShim.env })
    const K = readShimCallCount(countShim.counterFile)
    expect(K).toBeGreaterThan(0)

    for (let n = 1; n <= K; n++) {
      const w2 = mkdtempSync(join(tmpdir(), `dh-sweep-be-${n}-`))
      const srv = join(w2, 'server')
      const stg = join(w2, 'stage')
      const shimRoot = join(w2, 'shim')
      mkdirSync(srv, { recursive: true })
      seedBackend(srv, 'OLD')
      writeFileSync(join(srv, DEPLOYHUB_SWAP_MARKER), 'src\n')
      const snap = snapshotDir(srv, { ignore: ['.deployhub-deps-staging'] })
      seedBackend(stg, 'NEW')
      const arc = join(w2, 'b.tgz')
      packTgz(stg, arc, 'src', 'package.json', 'package-lock.json', 'server.js')
      const { env, counterFile } = makeFailingShim(shimRoot, 'mv', n)
      const run = runBash(
        buildBackendInstallScript({
          target: srv,
          sourceFolder: 'src',
          rootFiles: ['package.json', 'package-lock.json', 'server.js'],
          tmpArchive: arc,
          depsUnchanged: true
        }),
        { ...process.env, TMPDIR: w2, ...env }
      )
      expect(readShimCallCount(counterFile)).toBeGreaterThanOrEqual(n)
      expect(run.status).not.toBe(0)
      expect(run.out).toMatch(/failure|rolling back|archive is missing/i)
      assertExecCleanup(srv, arc, snap, {
        scriptName: 'buildBackendInstallScript',
        fixture: 'sweep-be',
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
    void beforeOld
  })

  it('frontend: count mv and sweep failures', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-sweep-fe-'))
    const server = join(work, 'srv')
    const stage = join(work, 'stage')
    mkdirSync(join(server, 'dist'), { recursive: true })
    writeFileSync(join(server, 'dist', 'index.html'), 'OLD\n')
    mkdirSync(join(stage, 'dist'), { recursive: true })
    writeFileSync(join(stage, 'dist', 'index.html'), 'NEW\n')
    const tgz = join(work, 'f.tgz')
    packTgz(stage, tgz, 'dist')
    const countShim = makeFailingShim(join(work, 'shim'), 'mv', null)
    runBash(
      buildFrontendInstallScript({ target: server, folderName: 'dist', tmpArchive: tgz }),
      { ...process.env, TMPDIR: work, ...countShim.env }
    )
    const K = readShimCallCount(countShim.counterFile)
    expect(K).toBeGreaterThan(0)
    const preCommitMaxFail = 3
    for (let n = 1; n <= K; n++) {
      const w2 = mkdtempSync(join(tmpdir(), `dh-fe-${n}-`))
      const srv = join(w2, 'srv')
      const stg = join(w2, 'stage')
      mkdirSync(join(srv, 'dist'), { recursive: true })
      writeFileSync(join(srv, 'dist', 'index.html'), 'OLD\n')
      const snap = snapshotDir(srv)
      mkdirSync(join(stg, 'dist'), { recursive: true })
      writeFileSync(join(stg, 'dist', 'index.html'), 'NEW\n')
      const arc = join(w2, 'f.tgz')
      packTgz(stg, arc, 'dist')
      const { env, counterFile } = makeFailingShim(join(w2, 'shim'), 'mv', n)
      const run = runBash(
        buildFrontendInstallScript({ target: srv, folderName: 'dist', tmpArchive: arc }),
        { ...process.env, TMPDIR: w2, ...env }
      )
      expect(readShimCallCount(counterFile)).toBeGreaterThanOrEqual(n)
      if (n > preCommitMaxFail) {
        rmSync(w2, { recursive: true, force: true })
        continue
      }
      expect(run.status).not.toBe(0)
      expectSnapshotsEqual(snapshotDir(srv), snap, {
        scriptName: 'buildFrontendInstallScript',
        fixture: 'sweep-fe',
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

  it('tar failure before swap leaves backend untouched', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-tar-fail-'))
    const server = join(work, 'server')
    mkdirSync(server, { recursive: true })
    seedBackend(server, 'OLD')
    const before = snapshotDir(server)
    const { env } = makeFailingShim(join(work, 'shim'), 'tar', 1)
    const run = runBash(
      buildBackendInstallScript({
        target: server,
        sourceFolder: 'src',
        rootFiles: ['package.json'],
        tmpArchive: join(work, 'missing.tgz'),
        depsUnchanged: true
      }),
      { ...process.env, TMPDIR: work, ...env }
    )
    expect(run.status).not.toBe(0)
    expectSnapshotsEqual(snapshotDir(server), before, {
      scriptName: 'buildBackendInstallScript',
      injectedCommand: 'tar',
      n: 1,
      exitCode: run.status,
      runOutput: run.out,
      serverDir: server
    })
    rmSync(work, { recursive: true, force: true })
  })
})