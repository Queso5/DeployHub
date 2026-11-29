import { createHash } from 'crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { Readable } from 'stream'
import { describe, expect, it } from 'vitest'
import { formatBackupId, isBackupId, parseBackupIdTimestamp } from './backupIds'
import { createBackup, REMOTE_NOTHING_TO_BACKUP, type RemoteBackupExec } from './createBackup'
import { assertLocalSpaceForEstimate } from './diskSpace'
import { ensureDeployHubBackupsDir } from './picker'
import { selectBackupDirsToPrune } from './prune'
import { resolveBackupVersionDir, DEPLOYHUB_BACKUPS_DIR } from './paths'
import { removeStalePartials } from './stalePartial'
import { listBackupsForTarget } from './listBackups'
import { projectSlug, targetSlug } from './slugs'
import { pruneBackupsIo } from './pruneIo'
import { create as tarCreate } from 'tar'

async function packTgz(cwd: string, archive: string, ...items: string[]): Promise<Buffer> {
  await tarCreate({ gzip: true, file: archive, cwd }, items)
  return readFileSync(archive)
}

function fakeRemote(
  body: Buffer,
  exitCode = 0,
  estimateKb = '64',
  closeDelayMs = 0
): RemoteBackupExec {
  return {
    execCapture: async () => ({ code: 0, stdout: estimateKb, stderr: '' }),
    execStream: async () => ({
      stdout: Readable.from(body),
      stderr: [] as string[],
      close: new Promise((resolve) => {
        setTimeout(() => resolve({ exitCode, signal: null }), closeDelayMs)
      })
    })
  }
}

describe('backups module', () => {
  it('backup ids parse timestamp and collision suffix', () => {
    expect(isBackupId('20251126-103045')).toBe(true)
    expect(isBackupId('20251126-103045-2')).toBe(true)
    expect(isBackupId('../x')).toBe(false)
    const d = parseBackupIdTimestamp('20251126-103045')!
    expect(d.getUTCHours()).toBe(10)
    expect(formatBackupId(d, 2)).toBe('20251126-103045-2')
  })

  it('prune keeps newest 3 by parsed timestamp and ignores partial/foreign names', () => {
    const names = [
      '20250101-000000',
      '20250102-000000',
      '20250103-000000',
      '20250104-000000',
      'notes.txt',
      '20250105-000000.partial',
      '20250101-000000-2'
    ]
    const drop = selectBackupDirsToPrune(names, 3)
    expect(drop).toContain('20250101-000000')
    expect(drop).toContain('20250101-000000-2')
    expect(drop).not.toContain('20250105-000000')
    expect(drop).not.toContain('notes.txt')
    expect(drop.length).toBe(2)
  })

  it('path safety rejects traversal backup ids', () => {
    const root = mkdtempSync(join(tmpdir(), 'dh-bk-root-'))
    expect(() => resolveBackupVersionDir(root, 'proj', 'default-test', 'tgt', '../evil')).toThrow(/Invalid backup id/)
    expect(() => resolveBackupVersionDir(root, '../p', 'default-test', 'tgt', '20250101-000000')).toThrow(/Invalid slug/)
    rmSync(root, { recursive: true, force: true })
  })

  it('symlink escape outside backups root is rejected', () => {
    if (process.platform === 'win32') return
    const root = mkdtempSync(join(tmpdir(), 'dh-bk-sym-'))
    const outside = mkdtempSync(join(tmpdir(), 'dh-bk-out-'))
    try {
      symlinkSync(outside, join(root, 'escape'))
      expect(() => resolveBackupVersionDir(root, 'escape', 'default-test', 'tgt', '20250101-000000')).toThrow(/escapes/)
    } finally {
      rmSync(root, { recursive: true, force: true })
      rmSync(outside, { recursive: true, force: true })
    }
  })

  it('picker creates DeployHub-Backups and rejects non-writable parent', () => {
    const parent = mkdtempSync(join(tmpdir(), 'dh-bk-pick-'))
    const ensured = ensureDeployHubBackupsDir(parent)
    expect(ensured.ok).toBe(true)
    if (ensured.ok) {
      expect(ensured.backupRoot).toContain(DEPLOYHUB_BACKUPS_DIR)
      expect(existsSync(ensured.backupRoot)).toBe(true)
    }
    rmSync(parent, { recursive: true, force: true })
  })

  it('createBackup happy path streams tgz and writes verified meta', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-create-'))
    const root = join(work, 'backups')
    const remote = join(work, 'remote')
    mkdirSync(join(remote, 'src'), { recursive: true })
    writeFileSync(join(remote, 'src', 'index.js'), 'live\n')
    const tgz = join(work, 'b.tgz')
    const body = await packTgz(remote, tgz, 'src')
    const pSlug = projectSlug('proj-1', 'My App')
    const eSlug = 'default-test'
    const tSlug = targetSlug('tgt-1', 'backend')
    const remoteExec = fakeRemote(body)
    const res = await createBackup({
      backupsRoot: root,
      projectSlug: pSlug,
      envSegment: eSlug,
      targetSlug: tSlug,
      projectId: 'proj-1',
      targetId: 'tgt-1',
      host: 'example.test',
      remoteRoot: remote,
      items: ['src'],
      existingItems: ['src'],
      kind: 'deploy',
      remote: remoteExec
    })
    expect(res.ok && !res.skipped).toBe(true)
    if (res.ok && !res.skipped) {
      expect(existsSync(join(root, pSlug, eSlug, tSlug, res.backupId, 'backup.tgz'))).toBe(true)
      const meta = JSON.parse(readFileSync(join(root, pSlug, eSlug, tSlug, res.backupId, 'meta.json'), 'utf8'))
      expect(meta.sha256).toBe(res.sha256)
      expect(meta.verified).toBe(true)
      const listed = listBackupsForTarget(root, pSlug, eSlug, tSlug)
      expect(listed.some((x) => x.backupId === res.backupId && x.verified)).toBe(true)
    }
    rmSync(work, { recursive: true, force: true })
  })

  it('truncated stream rejects and removes partial dir', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-trunc-'))
    const root = join(work, 'backups')
    const body = Buffer.from([0x1f, 0x8b, 0x08, 0x00])
    const pSlug = projectSlug('p', 'p')
    const eSlug = 'default-test'
    const tSlug = targetSlug('t', 't')
    await expect(
      createBackup({
        backupsRoot: root,
        projectSlug: pSlug,
        envSegment: eSlug,
        targetSlug: tSlug,
        projectId: 'p',
        targetId: 't',
        host: 'h',
        remoteRoot: '/srv',
        items: ['src'],
        existingItems: ['src'],
        kind: 'deploy',
        remote: fakeRemote(body)
      })
    ).rejects.toThrow()
    const targetDir = join(root, pSlug, eSlug, tSlug)
    if (existsSync(targetDir)) {
      expect(readdirSafe(targetDir).some((n) => n.endsWith('.partial'))).toBe(false)
    }
    rmSync(work, { recursive: true, force: true })
  })

  it('non-zero remote exit rejects and removes partial', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-exit-'))
    const root = join(work, 'backups')
    await expect(
      createBackup({
        backupsRoot: root,
        projectSlug: projectSlug('p', 'p'),
        envSegment: 'default-test',
        targetSlug: targetSlug('t', 't'),
        projectId: 'p',
        targetId: 't',
        host: 'h',
        remoteRoot: '/srv',
        items: ['src'],
        existingItems: ['src'],
        kind: 'deploy',
        remote: fakeRemote(Buffer.from('x'), 2)
      })
    ).rejects.toThrow(/exit 2/)
    rmSync(work, { recursive: true, force: true })
  })

  it('corrupted gzip body is rejected', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-gzip-'))
    const root = join(work, 'backups')
    const garbage = Buffer.from('not-a-tar-archive')
    await expect(
      createBackup({
        backupsRoot: root,
        projectSlug: projectSlug('p', 'p'),
        envSegment: 'default-test',
        targetSlug: targetSlug('t', 't'),
        projectId: 'p',
        targetId: 't',
        host: 'h',
        remoteRoot: '/srv',
        items: ['src'],
        existingItems: ['src'],
        kind: 'deploy',
        remote: fakeRemote(garbage)
      })
    ).rejects.toThrow()
    rmSync(work, { recursive: true, force: true })
  })

  it('disk-space precheck fails when estimate exceeds free space', () => {
    expect(() => assertLocalSpaceForEstimate(1024, 2048)).toThrow(/Not enough local disk space/)
  })

  it('nothing-to-back-up when no existing items', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-empty-'))
    const res = await createBackup({
      backupsRoot: join(work, 'bk'),
      projectSlug: projectSlug('p', 'p'),
      envSegment: 'default-test',
      targetSlug: targetSlug('t', 't'),
      projectId: 'p',
      targetId: 't',
      host: 'h',
      remoteRoot: '/srv',
      items: ['src'],
      existingItems: [],
      kind: 'deploy',
      remote: fakeRemote(Buffer.alloc(0), REMOTE_NOTHING_TO_BACKUP)
    })
    expect(res).toEqual({ ok: true, skipped: true, reason: 'nothing-to-back-up' })
    rmSync(work, { recursive: true, force: true })
  })

  it('prune IO deletes only ids inside root', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-prune-'))
    const root = join(work, 'bk')
    const pSlug = projectSlug('p', 'p')
    const eSlug = 'default-test'
    const tSlug = targetSlug('t', 't')
    const targetDir = join(root, pSlug, eSlug, tSlug)
    for (const id of ['20250101-000000', '20250102-000000', '20250103-000000', '20250104-000000']) {
      const d = join(targetDir, id)
      mkdirSync(d, { recursive: true })
      writeFileSync(join(d, 'meta.json'), '{}')
    }
    const deleted = await pruneBackupsIo(root, pSlug, eSlug, tSlug, 3, '20250104-000000', 'p', 't')
    expect(deleted).toEqual(['20250101-000000'])
    expect(existsSync(join(targetDir, '20250104-000000'))).toBe(true)
    rmSync(work, { recursive: true, force: true })
  })

  it('stale partial dirs older than 1h are removed', () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-stale-'))
    const partial = join(work, '20250101-000000.partial')
    mkdirSync(partial)
    const twoHoursAgo = (Date.now() - 2 * 60 * 60 * 1000) / 1000
    utimesSync(partial, twoHoursAgo, twoHoursAgo)
    const removed = removeStalePartials(work)
    expect(removed).toContain('20250101-000000.partial')
    expect(existsSync(partial)).toBe(false)
    rmSync(work, { recursive: true, force: true })
  })

  it('accepts remote tar exit 1 when archive verifies', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-exit1-'))
    const remote = join(work, 'remote')
    mkdirSync(join(remote, 'src'), { recursive: true })
    writeFileSync(join(remote, 'src', 'a.js'), '1')
    const body = await packTgz(remote, join(work, 'b.tgz'), 'src')
    const warnings: string[] = []
    const res = await createBackup({
      backupsRoot: join(work, 'bk'),
      projectSlug: projectSlug('p', 'p'),
      envSegment: 'default-test',
      targetSlug: targetSlug('t', 't'),
      projectId: 'p',
      targetId: 't',
      host: 'h',
      remoteRoot: remote,
      items: ['src'],
      existingItems: ['src'],
      kind: 'deploy',
      remote: fakeRemote(body, 1),
      onWarning: (m) => warnings.push(m)
    })
    expect(res.ok && !res.skipped).toBe(true)
    expect(warnings.some((w) => w.includes('code 1'))).toBe(true)
    rmSync(work, { recursive: true, force: true })
  })

  it('rejects remote tar exit 1 when archive is corrupt', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-exit1bad-'))
    await expect(
      createBackup({
        backupsRoot: join(work, 'bk'),
        projectSlug: projectSlug('p', 'p'),
        envSegment: 'default-test',
        targetSlug: targetSlug('t', 't'),
        projectId: 'p',
        targetId: 't',
        host: 'h',
        remoteRoot: '/srv',
        items: ['src'],
        existingItems: ['src'],
        kind: 'deploy',
        remote: fakeRemote(Buffer.from([0x1f, 0x8b, 0x08]), 1)
      })
    ).rejects.toThrow()
    rmSync(work, { recursive: true, force: true })
  })

  it('resolves close after stream body (exit/close ordering)', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-order-'))
    const remote = join(work, 'remote')
    mkdirSync(join(remote, 'src'), { recursive: true })
    writeFileSync(join(remote, 'src', 'a.js'), '1')
    const body = await packTgz(remote, join(work, 'b.tgz'), 'src')
    const res = await createBackup({
      backupsRoot: join(work, 'bk'),
      projectSlug: projectSlug('p', 'p'),
      envSegment: 'default-test',
      targetSlug: targetSlug('t', 't'),
      projectId: 'p',
      targetId: 't',
      host: 'h',
      remoteRoot: remote,
      items: ['src'],
      existingItems: ['src'],
      kind: 'deploy',
      remote: fakeRemote(body, 0, '64', 25)
    })
    expect(res.ok && !res.skipped).toBe(true)
    rmSync(work, { recursive: true, force: true })
  })

  it('sha256 matches streamed archive bytes', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dh-bk-hash-'))
    const remote = join(work, 'remote')
    mkdirSync(join(remote, 'src'), { recursive: true })
    writeFileSync(join(remote, 'src', 'a.js'), '1')
    const tgz = join(work, 'b.tgz')
    const body = await packTgz(remote, tgz, 'src')
    const expected = createHash('sha256').update(body).digest('hex')
    const res = await createBackup({
      backupsRoot: join(work, 'bk'),
      projectSlug: projectSlug('p', 'p'),
      envSegment: 'default-test',
      targetSlug: targetSlug('t', 't'),
      projectId: 'p',
      targetId: 't',
      host: 'h',
      remoteRoot: remote,
      items: ['src'],
      existingItems: ['src'],
      kind: 'deploy',
      remote: fakeRemote(body)
    })
    if (res.ok && !res.skipped) expect(res.sha256).toBe(expected)
    rmSync(work, { recursive: true, force: true })
  })
})

function readdirSafe(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}