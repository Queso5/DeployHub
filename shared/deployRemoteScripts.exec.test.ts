import { spawnSync } from 'child_process'
import { createHash } from 'crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import {
  BACKEND_RESTORE_EXIT_NO_PREVIOUS,
  buildBackendInstallScript,
  buildBackendRestoreScript,
  buildFrontendInstallScript,
  buildInstallDepsScript
} from './deployRemoteScripts'
import { expectExitStatus, npmShimShellInit } from './deployRemoteScripts.execHelpers'

const isWin = process.platform === 'win32'

function runBash(script: string, env: NodeJS.ProcessEnv = process.env): { status: number | null; out: string } {
  const r = spawnSync('bash', ['-c', script], { env, encoding: 'utf8' })
  return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }
}

function shaFile(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function packTgz(cwd: string, archive: string, ...items: string[]): void {
  const r = spawnSync('tar', ['-czf', archive, '-C', cwd, ...items], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`tar pack failed: ${r.stderr}`)
}

function writeBackendTree(root: string, tag: string): void {
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'src', 'index.js'), `module.exports = '${tag}-src';\n`)
  writeFileSync(join(root, 'package.json'), `{"name":"${tag}-pkg"}\n`)
  writeFileSync(join(root, 'package-lock.json'), `lock-${tag}\n`)
  writeFileSync(join(root, 'server.js'), `// ${tag}-server\n`)
}

function snapshotBackend(root: string): Record<string, string> {
  return {
    src: shaFile(join(root, 'src', 'index.js')),
    packageJson: shaFile(join(root, 'package.json')),
    lock: shaFile(join(root, 'package-lock.json')),
    server: shaFile(join(root, 'server.js'))
  }
}

function makeMvShim(shimDir: string, failAt: number): { env: NodeJS.ProcessEnv; countFile: string } {
  mkdirSync(shimDir, { recursive: true })
  const countFile = join(shimDir, 'mv.count')
  const shimPath = join(shimDir, 'mv')
  const realMv = spawnSync('bash', ['-c', 'command -v mv'], { encoding: 'utf8' }).stdout.trim()
  writeFileSync(
    shimPath,
    `#!/usr/bin/env bash
set -e
c="${countFile.replace(/\\/g, '/')}"
n=$(cat "$c" 2>/dev/null || echo 0)
n=$((n+1))
echo "$n" > "$c"
if [ "$n" -eq ${failAt} ]; then
  echo "simulated mv failure at call $n" >&2
  exit 1
fi
exec ${quoteForBash(realMv)} "$@"
`,
    { mode: 0o755 }
  )
  const pathEnv = `${shimDir}:${process.env.PATH ?? ''}`
  return { env: { ...process.env, PATH: pathEnv, DEPLOYHUB_MV_FAIL_AT: String(failAt) }, countFile }
}

function quoteForBash(p: string): string {
  return `'${p.replace(/'/g, `'\\''`)}'`
}

describe.skipIf(isWin)('deployRemoteScripts exec (bash)', () => {
  it('backend happy path: swaps all items and keeps .old', () => {
    const work = mkdtempSync(join(tmpdir(), 'deployhub-exec-'))
    const server = join(work, 'server')
    const staging = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    writeBackendTree(server, 'OLD')

    const before = snapshotBackend(server)
    writeBackendTree(staging, 'NEW')
    const tgz = join(work, 'bundle.tgz')
    packTgz(staging, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')

    const script = buildBackendInstallScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      tmpArchive: tgz
    })
    const run = runBash(script)
    expect(run.status).toBe(0)
    expect(readFileSync(join(server, 'src', 'index.js'), 'utf8')).toContain('NEW-src')
    expect(existsSync(join(server, 'src.old'))).toBe(true)
    expect(shaFile(join(server, 'src.old', 'index.js'))).toBe(before.src)
    expect(!existsSync(tgz)).toBe(true)

    rmSync(work, { recursive: true, force: true })
  })

  it('frontend happy path', () => {
    const work = mkdtempSync(join(tmpdir(), 'deployhub-exec-fe-'))
    const server = join(work, 'srv')
    const staging = join(work, 'stage')
    mkdirSync(join(server, 'dist'), { recursive: true })
    writeFileSync(join(server, 'dist', 'index.html'), 'OLD\n')
    mkdirSync(join(staging, 'dist'), { recursive: true })
    writeFileSync(join(staging, 'dist', 'index.html'), 'NEW\n')
    const tgz = join(work, 'b.tgz')
    packTgz(staging, tgz, 'dist')
    const script = buildFrontendInstallScript({ target: server, folderName: 'dist', tmpArchive: tgz })
    const run = runBash(script)
    expect(run.status).toBe(0)
    expect(readFileSync(join(server, 'dist', 'index.html'), 'utf8')).toBe('NEW\n')
    expect(readFileSync(join(server, 'dist.old', 'index.html'), 'utf8')).toBe('OLD\n')
    rmSync(work, { recursive: true, force: true })
  })

  it('backend archive missing src leaves live tree unchanged', () => {
    const work = mkdtempSync(join(tmpdir(), 'deployhub-exec-miss-'))
    const server = join(work, 'server')
    const staging = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    writeBackendTree(server, 'OLD')
    const before = snapshotBackend(server)
    mkdirSync(staging, { recursive: true })
    writeFileSync(join(staging, 'package.json'), '{}\n')
    const tgz = join(work, 'b.tgz')
    packTgz(staging, tgz, 'package.json')
    const script = buildBackendInstallScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json'],
      tmpArchive: tgz
    })
    const run = runBash(script)
    expect(run.status).not.toBe(0)
    expect(snapshotBackend(server)).toEqual(before)
    rmSync(work, { recursive: true, force: true })
  })

  it('backend restores all items and reports missing .old on first deploy', () => {
    const work = mkdtempSync(join(tmpdir(), 'deployhub-exec-restore-'))
    const server = join(work, 'server')
    mkdirSync(server, { recursive: true })
    writeBackendTree(server, 'LIVE')
    const script = buildBackendRestoreScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js']
    })
    const run = runBash(script)
    expect(run.status).toBe(BACKEND_RESTORE_EXIT_NO_PREVIOUS)
    expect(run.out).toContain('no previous version to restore')
    rmSync(work, { recursive: true, force: true })
  })

  it('backend partial restore reports skipped items', () => {
    const work = mkdtempSync(join(tmpdir(), 'deployhub-exec-partial-'))
    const server = join(work, 'server')
    mkdirSync(join(server, 'src'), { recursive: true })
    mkdirSync(join(server, 'src.old'), { recursive: true })
    writeFileSync(join(server, 'src.old', 'index.js'), 'rollback-src\n')
    writeFileSync(join(server, 'src', 'index.js'), 'broken\n')
    writeFileSync(join(server, 'package.json.old'), '{"old":true}\n')
    writeFileSync(join(server, 'package.json'), '{"new":true}\n')
    const script = buildBackendRestoreScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js']
    })
    const run = runBash(script)
    expect(run.status).toBe(0)
    expect(run.out).toContain('RESTORED:src')
    expect(run.out).toContain('SKIPPED:package-lock.json')
    expect(readFileSync(join(server, 'src', 'index.js'), 'utf8')).toContain('rollback-src')
    rmSync(work, { recursive: true, force: true })
  })

  it('backend mv failure mid-swap restores original tree', () => {
    const work = mkdtempSync(join(tmpdir(), 'deployhub-exec-mvfail-'))
    const server = join(work, 'server')
    const staging = join(work, 'stage')
    const shimDir = join(work, 'shim-bin')
    mkdirSync(server, { recursive: true })
    writeBackendTree(server, 'OLD')
    const before = snapshotBackend(server)
    writeBackendTree(staging, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(staging, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')

    // Fail on 3rd mv: after moving src to .old (covers mid transactional swap).
    const { env } = makeMvShim(shimDir, 3)
    const script = buildBackendInstallScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      tmpArchive: tgz
    })
    const run = runBash(script, env)
    expect(run.status).not.toBe(0)
    expect(snapshotBackend(server)).toEqual(before)
    expect(!existsSync(tgz)).toBe(true)
    rmSync(work, { recursive: true, force: true })
  })

  it('install deps script runs npm shim', () => {
    const work = mkdtempSync(join(tmpdir(), 'deployhub-exec-npm-'))
    const server = join(work, 'server')
    const shimDir = join(work, 'bin')
    mkdirSync(server, { recursive: true })
    mkdirSync(shimDir, { recursive: true })
    const log = join(work, 'npm.log')
    const npmShim = join(shimDir, 'npm')
    writeFileSync(
      npmShim,
      `#!/usr/bin/env bash
echo "$*" >> '${log.replace(/'/g, `'\\''`)}'
exit 0
`,
      { mode: 0o755 }
    )
    writeFileSync(join(server, 'package-lock.json'), '{}\n')
    const init = npmShimShellInit(shimDir)
    const script = buildInstallDepsScript({ backendRoot: server, hasLockFile: true, npmShellInit: init })
    const run = runBash(script, { ...process.env, PATH: `${shimDir}:${process.env.PATH ?? ''}` })
    expectExitStatus(run, 0, 'install deps npm ci shim')
    expect(readFileSync(log, 'utf8')).toContain('ci')
    const scriptInstall = buildInstallDepsScript({
      backendRoot: server,
      hasLockFile: false,
      npmShellInit: init
    })
    rmSync(log, { force: true })
    const run2 = runBash(scriptInstall, { ...process.env, PATH: `${shimDir}:${process.env.PATH ?? ''}` })
    expectExitStatus(run2, 0, 'install deps npm install shim')
    expect(readFileSync(log, 'utf8')).toContain('install')
    rmSync(work, { recursive: true, force: true })
  })

  it('hostile path with spaces still swaps in place', () => {
    const work = mkdtempSync(join(tmpdir(), 'deployhub-exec-hostile-'))
    const server = join(work, 'my app dir')
    const staging = join(work, 'stage')
    mkdirSync(server, { recursive: true })
    writeBackendTree(server, 'OLD')
    writeBackendTree(staging, 'NEW')
    const tgz = join(work, 'b.tgz')
    packTgz(staging, tgz, 'src', 'package.json', 'package-lock.json', 'server.js')
    const script = buildBackendInstallScript({
      target: server,
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      tmpArchive: tgz
    })
    const run = runBash(script)
    expect(run.status).toBe(0)
    expect(readFileSync(join(server, 'src', 'index.js'), 'utf8')).toContain('NEW-src')
    rmSync(work, { recursive: true, force: true })
  })
})