import { describe, expect, it } from 'vitest'
import {
  assertSafeFolderName,
  assertValidRemotePath,
  buildBackendInstallScript,
  buildFrontendInstallScript,
  buildInstallDepsScript,
  buildRestartScript,
  quoteShellSingle
} from './deployRemoteScripts'
import { DeployEngine } from './deployEngine'
import type { DeployConfig } from './types'

describe('quoteShellSingle', () => {
  it('escapes hostile shell metacharacters inside single quotes', () => {
    const raw = `a'; $(rm -rf /); \`id\`; "x; y`
    const q = quoteShellSingle(raw)
    expect(q.startsWith("'") && q.endsWith("'")).toBe(true)
    expect(q).toContain(`'\\''`)
    expect(
      buildFrontendInstallScript({
        target: raw,
        tmpArchive: '/tmp/a.tgz',
        items: [{ name: 'dist', kind: 'dir' }],
        archiveDirs: ['dist'],
        archiveFiles: []
      })
    ).toContain(q)
  })
})

describe('buildFrontendInstallScript', () => {
  it('matches snapshot', () => {
    const script = buildFrontendInstallScript({
      target: '/var/www/app',
      tmpArchive: '/tmp/deployhub_abc.tgz',
      items: [{ name: 'dist', kind: 'dir' }],
      archiveDirs: ['dist'],
      archiveFiles: []
    })
    expect(script).toMatchSnapshot()
    expect(script).toContain('refusing unsafe target path')
    expect(script).toContain('tar -xzpf')
    expect(script).toContain('trap on_exit EXIT')
  })

  it('quotes paths with spaces', () => {
    const script = buildFrontendInstallScript({
      target: '/var/www/my app',
      tmpArchive: '/tmp/x t.gz',
      items: [{ name: 'dist', kind: 'dir' }],
      archiveDirs: ['dist'],
      archiveFiles: []
    })
    expect(script).toContain("'/var/www/my app'")
    expect(script).toContain("'/tmp/x t.gz'")
  })
})

describe('buildBackendInstallScript', () => {
  it('matches snapshot', () => {
    const script = buildBackendInstallScript({
      target: '/var/www/api',
      sourceFolder: 'src',
      rootFiles: ['package.json', 'server.js'],
      tmpArchive: '/tmp/deployhub_backend.tgz'
    })
    expect(script).toMatchSnapshot()
    expect(script).toContain('tar -xzpf')
  })
})

describe('buildInstallDepsScript', () => {
  it('uses npm ci when lockfile exists', () => {
    const script = buildInstallDepsScript({ backendRoot: '/var/www/api', hasLockFile: true })
    expect(script).toContain('npm ci')
    expect(script).toMatchSnapshot()
  })

  it('uses npm install without lockfile', () => {
    const script = buildInstallDepsScript({ backendRoot: '/var/www/api', hasLockFile: false })
    expect(script).toContain('npm install')
    expect(script).not.toContain('npm ci')
  })
})

describe('buildRestartScript', () => {
  it('matches snapshot', () => {
    expect(
      buildRestartScript({ backendRoot: '/var/www/api', pm2Name: 'app-api' })
    ).toMatchSnapshot()
  })
})

describe('assertValidRemotePath', () => {
  it('rejects unsafe remote paths', () => {
    expect(() => assertValidRemotePath('/', 'x')).toThrow()
    expect(() => assertValidRemotePath('/var', 'x')).toThrow()
    expect(() => assertValidRemotePath('/var/www/../etc', 'x')).toThrow()
    expect(() => assertValidRemotePath('relative/path', 'x')).toThrow()
  })

  it('accepts deep absolute paths', () => {
    expect(() => assertValidRemotePath('/var/www/myapp/api', 'api')).not.toThrow()
  })
})

describe('assertSafeFolderName', () => {
  it('rejects traversal or nested names', () => {
    expect(() => assertSafeFolderName('src/../x', 'sourceFolder', 'be')).toThrow()
    expect(() => assertSafeFolderName('dist/nested', 'distFolder', 'fe')).toThrow()
  })
})

describe('DeployEngine.validate path rules', () => {
  const mk = (over: Partial<DeployConfig>): DeployConfig => ({
    host: '1.2.3.4',
    port: 22,
    frontends: [],
    backends: [],
    ...over
  })

  it('rejects bad distFolder at validate time', () => {
    const engine = new DeployEngine(
      '/proj',
      mk({
        frontends: [
          {
            local: 'web',
            remotePath: '/var/www/app',
            build: 'npm run build',
            distFolder: '../dist'
          }
        ]
      }),
      { keyPath: __filename, defaultUser: 'deploy', knownHosts: {} },
      '',
      () => {}
    )
    expect(() => engine.validate()).toThrow(/distFolder/)
  })
})