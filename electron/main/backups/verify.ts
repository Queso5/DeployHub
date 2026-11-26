import { createHash } from 'crypto'
import { createReadStream } from 'fs'
import type { ReadEntry } from 'tar'
import { Readable } from 'stream'
import { list as tarList } from 'tar'

export async function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    createReadStream(path)
      .on('data', (c) => h.update(c))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')))
  })
}

export async function listTarEntries(tgzPath: string): Promise<string[]> {
  const entries: string[] = []
  await tarList({
    file: tgzPath,
    onentry: (entry: ReadEntry) => {
      entries.push(entry.path.replace(/^\.\//, ''))
    }
  })
  return entries
}

export function entriesContainAll(listed: readonly string[], expected: readonly string[]): boolean {
  const set = new Set(listed.map((e) => e.replace(/\/$/, '')))
  for (const item of expected) {
    const norm = item.replace(/\/$/, '')
    const found = [...set].some((e) => e === norm || e.startsWith(norm + '/'))
    if (!found) return false
  }
  return true
}

/** Quick gzip integrity probe: tar reader throws on truncated/corrupt archives. */
export async function verifyArchiveReadable(tgzPath: string, expectedItems: readonly string[]): Promise<void> {
  const entries = await listTarEntries(tgzPath)
  if (entries.length === 0) throw new Error('Backup archive is empty')
  if (!entriesContainAll(entries, expectedItems)) {
    throw new Error('Backup archive is missing expected paths')
  }
}

export async function verifySha256(path: string, expected: string): Promise<void> {
  const got = await sha256File(path)
  if (got.toLowerCase() !== expected.toLowerCase()) {
    throw new Error('Backup sha256 mismatch after download')
  }
}

export function hashStreamPipe(
  source: Readable,
  dest: NodeJS.WritableStream,
  onProgress?: (bytes: number) => void
): { sha256: Promise<string> } {
  const h = createHash('sha256')
  let bytes = 0
  source.on('data', (chunk: Buffer) => {
    bytes += chunk.length
    h.update(chunk)
    onProgress?.(bytes)
  })
  source.pipe(dest)
  return {
    sha256: new Promise((resolve, reject) => {
      dest.on('error', reject)
      source.on('error', reject)
      dest.on('finish', () => resolve(h.digest('hex')))
    })
  }
}