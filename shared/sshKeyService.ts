import {
  copyFileSync,
  chmodSync,
  existsSync,
  readFileSync,
  writeFileSync,
  statSync
} from 'fs'
import { basename, extname } from 'path'
import { generateKeyPairSync, createPrivateKey, createHash } from 'crypto'
import { randomUUID } from 'crypto'
import type { SshKeyAlgorithm, SshKeyRecord } from './types'
import {
  managedKeyFilePaths,
  sanitizeKeySlug,
  sshKeysDirectory,
  isPathUnderAllowedKeyRoot
} from './sshKeyPaths'
import { publicKeyOpenSshLine, detectPrivateKeyAlgorithm } from './opensshFormat'
import { loadPrivateKeyForSsh2 } from './ppkKey'

export type GenerateKeyParams = {
  name: string
  algorithm: SshKeyAlgorithm
  comment?: string
  passphrase?: string
}

export type GenerateKeyResult = {
  record: SshKeyRecord
  publicKeyLine: string
  fingerprintDisplay: string
}

export function listKeySummaries(
  records: SshKeyRecord[],
  projectsUsing: (id: string) => string[]
): Array<SshKeyRecord & { projects: string[]; passphraseProtected: boolean; keyAvailable: boolean }> {
  return records.map((r) => ({
    ...r,
    projects: projectsUsing(r.id),
    passphraseProtected: !!r.protectedPassphrase,
    keyAvailable: existsSync(r.privateKeyPath)
  }))
}

export function generateSshKey(params: GenerateKeyParams, existing: SshKeyRecord[]): GenerateKeyResult {
  const name = params.name.trim()
  if (!name) throw new Error('Key name is required.')
  if (existing.some((k) => k.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('A key with this name already exists.')
  }

  const slug = sanitizeKeySlug(name)
  const comment = (params.comment?.trim() || name).slice(0, 120)
  const paths = managedKeyFilePaths(slug, params.algorithm)
  if (existsSync(paths.privatePath) || existsSync(paths.publicPath)) {
    throw new Error('Key files already exist for this name. Choose a different name.')
  }

  const passphrase = params.passphrase ?? ''
  if (passphrase && passphrase.length < 8) {
    throw new Error('Passphrase must be at least 8 characters when set.')
  }

  const keyEncoding = passphrase
    ? {
        type: 'pkcs8' as const,
        format: 'pem' as const,
        cipher: 'aes-256-cbc' as const,
        passphrase
      }
    : { type: 'pkcs8' as const, format: 'pem' as const }
  const { publicKey, privateKey } =
    params.algorithm === 'rsa4096'
      ? generateKeyPairSync('rsa', {
          modulusLength: 4096,
          publicKeyEncoding: { type: 'spki', format: 'pem' },
          privateKeyEncoding: keyEncoding
        })
      : generateKeyPairSync('ed25519', {
          publicKeyEncoding: { type: 'spki', format: 'pem' },
          privateKeyEncoding: keyEncoding
        })

  writeFileSync(paths.privatePath, privateKey, { encoding: 'utf8', mode: 0o600 })
  try {
    chmodSync(paths.privatePath, 0o600)
  } catch {
    /* Windows may ignore */
  }

  const { line, fingerprintDisplay } = publicKeyOpenSshLine(privateKey, passphrase, comment)
  writeFileSync(paths.publicPath, line + '\n', 'utf8')

  const record: SshKeyRecord = {
    id: randomUUID().replace(/-/g, ''),
    name,
    algorithm: params.algorithm,
    privateKeyPath: paths.privatePath,
    publicKeyPath: paths.publicPath,
    comment,
    protectedPassphrase: null,
    createdAt: new Date().toISOString(),
    lastTestAt: null,
    lastTestStatus: null,
    lastTestHost: null
  }

  return { record, publicKeyLine: line, fingerprintDisplay }
}

export type ImportKeyParams = {
  name: string
  sourcePath: string
  copyIntoManagedStore: boolean
  passphrase?: string
}

export type DetectedKeyFormat = 'ppk' | 'pem' | 'openssh' | 'unknown'

export function detectKeyFileFormat(filePath: string): DetectedKeyFormat {
  const text = readFileSync(filePath, 'utf8')
  if (text.trimStart().startsWith('PuTTY-User-Key-File-')) return 'ppk'
  if (text.includes('BEGIN OPENSSH PRIVATE KEY')) return 'openssh'
  if (text.includes('BEGIN') && text.includes('PRIVATE KEY')) return 'pem'
  return 'unknown'
}

export async function validatePrivateKeyFile(
  filePath: string,
  passphrase: string
): Promise<{ algorithm: SshKeyAlgorithm | 'unsupported'; format: DetectedKeyFormat }> {
  const format = detectKeyFileFormat(filePath)
  if (format === 'unknown') throw new Error('Unrecognized private key format.')

  if (format === 'ppk') {
    const text = readFileSync(filePath, 'utf8')
    const enc = text.split('\n').find((l) => l.startsWith('Encryption: '))?.slice('Encryption: '.length).trim()
    const isEncrypted = enc && enc !== 'none'
    if (isEncrypted && !passphrase) {
      throw new Error('This PPK is passphrase-protected. Enter the passphrase, then import again.')
    }
    await loadPrivateKeyForSsh2(filePath, passphrase)
    const header = text.split('\n')[0] ?? ''
    const alg: SshKeyAlgorithm =
      header.includes('ssh-ed25519') || text.includes('ssh-ed25519') ? 'ed25519' : 'rsa4096'
    return { algorithm: alg, format }
  }

  const text = readFileSync(filePath, 'utf8')
  try {
    createPrivateKey(passphrase ? { key: text, passphrase, format: 'pem' } : { key: text, format: 'pem' })
  } catch (e) {
    const msg = (e as Error).message
    if (/bad decrypt|pass phrase|passphrase/i.test(msg)) {
      throw new Error('Incorrect passphrase or encrypted key requires a passphrase.')
    }
    throw new Error('Invalid or corrupted private key.')
  }

  const detected = detectPrivateKeyAlgorithm(text, passphrase)
  const algorithm: SshKeyAlgorithm | 'unsupported' =
    detected === 'ed25519' ? 'ed25519' : detected === 'rsa4096' ? 'rsa4096' : 'unsupported'
  if (algorithm === 'unsupported') {
    throw new Error('Key type is not Ed25519 or RSA.')
  }
  await loadPrivateKeyForSsh2(filePath, passphrase)
  return { algorithm, format }
}

export async function importSshKey(
  params: ImportKeyParams,
  existing: SshKeyRecord[]
): Promise<{ record: SshKeyRecord; publicKeyLine?: string; fingerprintDisplay?: string }> {
  const name = params.name.trim()
  if (!name) throw new Error('Key name is required.')
  if (existing.some((k) => k.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('A key with this name already exists.')
  }
  if (!existsSync(params.sourcePath)) throw new Error('Key file not found.')

  const stat = statSync(params.sourcePath)
  if (!stat.isFile()) throw new Error('Selected path is not a file.')

  const validation = await validatePrivateKeyFile(params.sourcePath, params.passphrase ?? '')
  if (validation.algorithm === 'unsupported') {
    throw new Error('Key type is not Ed25519 or RSA.')
  }
  const slug = sanitizeKeySlug(name)
  const paths = managedKeyFilePaths(slug, validation.algorithm)

  let privateKeyPath = params.sourcePath
  let publicKeyPath = ''
  let publicKeyLine: string | undefined
  let fingerprintDisplay: string | undefined

  if (params.copyIntoManagedStore) {
    if (existsSync(paths.privatePath)) {
      throw new Error('Managed key file already exists. Choose a different name.')
    }
    copyFileSync(params.sourcePath, paths.privatePath)
    try {
      chmodSync(paths.privatePath, 0o600)
    } catch {
      /* ignore */
    }
    privateKeyPath = paths.privatePath
    publicKeyPath = paths.publicPath

    if (validation.format !== 'ppk') {
      const pem = readFileSync(privateKeyPath, 'utf8')
      const meta = publicKeyOpenSshLine(pem, params.passphrase ?? '', name)
      publicKeyLine = meta.line
      fingerprintDisplay = meta.fingerprintDisplay
      writeFileSync(publicKeyPath, publicKeyLine + '\n', 'utf8')
    }
  } else {
    const ext = extname(params.sourcePath).toLowerCase()
    if (validation.format !== 'ppk' && ext !== '.ppk') {
      try {
        const pem = readFileSync(params.sourcePath, 'utf8')
        const meta = publicKeyOpenSshLine(pem, params.passphrase ?? '', name)
        publicKeyLine = meta.line
        fingerprintDisplay = meta.fingerprintDisplay
      } catch {
        /* optional */
      }
    }
    publicKeyPath = existsSync(paths.publicPath) ? paths.publicPath : ''
  }

  const record: SshKeyRecord = {
    id: randomUUID().replace(/-/g, ''),
    name,
    algorithm: validation.algorithm,
    privateKeyPath,
    publicKeyPath,
    comment: name,
    protectedPassphrase: null,
    createdAt: new Date().toISOString(),
    lastTestAt: null,
    lastTestStatus: null,
    lastTestHost: null
  }

  return { record, publicKeyLine, fingerprintDisplay }
}

export function getKeyPublicDetails(record: SshKeyRecord, passphrase: string): {
  publicKeyLine: string
  fingerprintDisplay: string
  algorithm: string
} {
  if (record.publicKeyPath && existsSync(record.publicKeyPath)) {
    const line = readFileSync(record.publicKeyPath, 'utf8').trim()
    const b64 = line.split(/\s+/)[1]
    if (b64) {
      const wire = Buffer.from(b64, 'base64')
      const fpRaw = createHash('sha256').update(wire).digest('base64')
      return {
        publicKeyLine: line,
        fingerprintDisplay: `SHA256:${fpRaw.replace(/=+$/, '')}`,
        algorithm: record.algorithm
      }
    }
  }

  const pem = readFileSync(record.privateKeyPath, 'utf8')
  if (pem.trimStart().startsWith('PuTTY-User-Key-File-')) {
    throw new Error('Generate a .pub from PuTTY or copy the key into managed storage with conversion.')
  }
  const meta = publicKeyOpenSshLine(pem, passphrase, record.comment || record.name)
  return { publicKeyLine: meta.line, fingerprintDisplay: meta.fingerprintDisplay, algorithm: meta.algorithm }
}

export function assertManagedKeyPath(keyPath: string): void {
  if (!isPathUnderAllowedKeyRoot(keyPath) && !existsSync(keyPath)) {
    throw new Error('Key path is not accessible.')
  }
}

export function safeKeyBasename(path: string): string {
  return basename(path)
}

export function sshKeysDirForUi(): string {
  return sshKeysDirectory()
}