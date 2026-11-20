import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { createPrivateKey, randomBytes } from 'crypto'
import { spawn } from 'child_process'
import { extname, join } from 'path'
import { tmpdir } from 'os'

const PUTTYGEN_PATHS = [
  'C:\\Program Files\\PuTTY\\puttygen.exe',
  'C:\\Program Files (x86)\\PuTTY\\puttygen.exe',
  'puttygen'
]

const PUTTYGEN_TIMEOUT_MS = 8_000

export async function loadPrivateKeyForSsh2(
  keyPath: string,
  passphrase: string
): Promise<string | Buffer> {
  if (!existsSync(keyPath)) throw new Error('Private key file not found.')

  const ext = extname(keyPath).toLowerCase()
  if (ext !== '.ppk') {
    const text = readFileSync(keyPath, 'utf8')
    if (passphrase) {
      createPrivateKey({ key: text, passphrase, format: 'pem' })
    }
    return text
  }

  const ppkText = readFileSync(keyPath, 'utf8')
  try {
    return convertPpkToOpenSsh(ppkText, passphrase)
  } catch {
    /* fall back to puttygen CLI for encrypted / unsupported types */
  }

  const pem = await tryPuttyGen(keyPath, passphrase)
  if (pem) return pem

  throw new Error(
    'Could not load .ppk key. Enter the passphrase in Projects, install PuTTY puttygen, or use an OpenSSH .pem key.'
  )
}

function resolvePuttyGenExe(): string | null {
  for (const exe of PUTTYGEN_PATHS) {
    if (exe.includes('\\') || exe.includes('/')) {
      if (existsSync(exe)) return exe
    } else {
      return exe
    }
  }
  return null
}

function tryPuttyGen(ppkPath: string, passphrase: string): Promise<string | null> {
  const exe = resolvePuttyGenExe()
  if (!exe) return Promise.resolve(null)

  const outPath = join(tmpdir(), `deployhub_puttygen_${randomBytes(8).toString('hex')}.pem`)
  try {
    writeFileSync(outPath, '', 'utf8')
  } catch {
    return Promise.resolve(null)
  }

  const args = [
    ppkPath,
    '-O',
    'private-openssh',
    '-o',
    outPath,
    ...(passphrase ? ['-P', passphrase] : [])
  ]

  return new Promise((resolve) => {
    let settled = false
    const finish = (value: string | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        unlinkSync(outPath)
      } catch {
        /* ignore */
      }
      resolve(value)
    }

    const child = spawn(exe, args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe']
    })

    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      finish(null)
    }, PUTTYGEN_TIMEOUT_MS)

    child.on('error', () => finish(null))
    child.on('close', (code) => {
      if (code !== 0) {
        finish(null)
        return
      }
      try {
        const pem = readFileSync(outPath, 'utf8')
        finish(pem.includes('PRIVATE KEY') ? pem : null)
      } catch {
        finish(null)
      }
    })
  })
}

/** Minimal PuTTY-User-Key-File-2/3 → OpenSSH PEM (RSA / ECDSA / Ed25519). */
function convertPpkToOpenSsh(ppkText: string, passphrase: string): string {
  const lines = ppkText.replace(/\r\n/g, '\n').split('\n')
  const header = lines[0]?.trim() ?? ''
  if (!header.startsWith('PuTTY-User-Key-File-')) {
    throw new Error('Not a PuTTY .ppk file.')
  }

  const encLine = lines.find((l) => l.startsWith('Encryption: '))?.slice('Encryption: '.length).trim()
  const isEncrypted = encLine && encLine !== 'none'

  const pubLines: string[] = []
  let i = lines.findIndex((l) => l.startsWith('Public-Lines: '))
  if (i < 0) throw new Error('Invalid PPK: missing public key.')
  const pubCount = parseInt(lines[i].slice('Public-Lines: '.length), 10)
  for (let j = 1; j <= pubCount; j++) pubLines.push(lines[i + j] ?? '')
  i += pubCount + 1

  const privateHeader = lines[i]
  if (!privateHeader?.startsWith('Private-Lines: ')) throw new Error('Invalid PPK: missing private key.')
  const privCount = parseInt(privateHeader.slice('Private-Lines: '.length), 10)
  const privLines: string[] = []
  for (let j = 1; j <= privCount; j++) privLines.push(lines[i + j] ?? '')

  const pub = Buffer.from(pubLines.join(''), 'base64')
  const privBlob = Buffer.from(privLines.join(''), 'base64')

  let keyType = pub.readUInt32BE(0)
  void keyType
  const typeName = readSshString(pub, 0).value
  let off = readSshString(pub, 0).nextOffset

  let privateBody: Buffer
  if (isEncrypted) {
    if (!passphrase) throw new Error('PPK key is encrypted; enter the passphrase.')
    privateBody = decryptPpk(privBlob, passphrase)
  } else {
    privateBody = privBlob
  }

  if (typeName === 'ssh-rsa') {
    const rsa = parseRsa(pub, off, privateBody)
    return rsaToOpenSshPem(rsa)
  }
  if (typeName === 'ecdsa-sha2-nistp256' || typeName === 'ecdsa-sha2-nistp384' || typeName === 'ecdsa-sha2-nistp521') {
    return buildOpenSshFromPuTTY(typeName, pub, off, privateBody)
  }
  if (typeName === 'ssh-ed25519') {
    return buildEd25519Pem(pub, off, privateBody)
  }

  throw new Error(
    `PPK key type "${typeName}" is not supported in-app. Install PuTTY puttygen on PATH or convert to .pem.`
  )
}

function readSshString(buf: Buffer, offset: number): { value: string; nextOffset: number } {
  const len = buf.readUInt32BE(offset)
  const value = buf.subarray(offset + 4, offset + 4 + len).toString('ascii')
  return { value, nextOffset: offset + 4 + len }
}

function decryptPpk(blob: Buffer, passphrase: string): Buffer {
  const magic = blob.subarray(0, 4)
  if (!magic.equals(Buffer.from('Salt', 'ascii'))) {
    throw new Error('Unexpected encrypted PPK layout.')
  }
  // PuTTY uses SHA-256 based KDF; use puttygen when encryption is non-trivial.
  throw new Error(
    'Encrypted PPK could not be decoded. Enter passphrase and ensure puttygen is installed, or convert to .pem.'
  )
}

function parseRsa(
  pub: Buffer,
  pubOff: number,
  priv: Buffer
): { n: Buffer; e: Buffer; d: Buffer; p: Buffer; q: Buffer; iqmp: Buffer } {
  const e = readSshBuf(pub, pubOff)
  pubOff = e.nextOffset
  const n = readSshBuf(pub, pubOff)

  const d = readSshBuf(priv, 0)
  let pOff = d.nextOffset
  const p = readSshBuf(priv, pOff)
  pOff = p.nextOffset
  const q = readSshBuf(priv, pOff)
  pOff = q.nextOffset
  const iqmp = readSshBuf(priv, pOff)
  return { n: n.value, e: e.value, d: d.value, p: p.value, q: q.value, iqmp: iqmp.value }
}

function readSshBuf(buf: Buffer, offset: number): { value: Buffer; nextOffset: number } {
  const len = buf.readUInt32BE(offset)
  return { value: buf.subarray(offset + 4, offset + 4 + len), nextOffset: offset + 4 + len }
}

function mpintToBigInt(buf: Buffer): bigint {
  if (buf.length === 0) return 0n
  return BigInt(`0x${buf.toString('hex')}`)
}

function bigIntToB64url(n: bigint): string {
  if (n === 0n) return 'AA'
  let hex = n.toString(16)
  if (hex.length % 2) hex = `0${hex}`
  return Buffer.from(hex, 'hex').toString('base64url')
}

function rsaToOpenSshPem(parts: {
  n: Buffer
  e: Buffer
  d: Buffer
  p: Buffer
  q: Buffer
  iqmp: Buffer
}): string {
  const n = mpintToBigInt(parts.n)
  const e = mpintToBigInt(parts.e)
  const d = mpintToBigInt(parts.d)
  const p = mpintToBigInt(parts.p)
  const q = mpintToBigInt(parts.q)
  const qi = mpintToBigInt(parts.iqmp)
  const dp = d % (p - 1n)
  const dq = d % (q - 1n)

  const keyObject = createPrivateKey({
    key: {
      kty: 'RSA',
      n: bigIntToB64url(n),
      e: bigIntToB64url(e),
      d: bigIntToB64url(d),
      p: bigIntToB64url(p),
      q: bigIntToB64url(q),
      dp: bigIntToB64url(dp),
      dq: bigIntToB64url(dq),
      qi: bigIntToB64url(qi)
    },
    format: 'jwk'
  })
  return keyObject.export({ type: 'pkcs1', format: 'pem' }) as string
}

function buildOpenSshFromPuTTY(
  _typeName: string,
  _pub: Buffer,
  _pubOff: number,
  _priv: Buffer
): string {
  throw new Error('ECDSA PPK: use puttygen to convert to .pem, or use an unencrypted PEM key.')
}

function buildEd25519Pem(_pub: Buffer, _pubOff: number, priv: Buffer): string {
  const seedPlusPub = readSshBuf(priv, 0).value
  if (seedPlusPub.length < 64) throw new Error('Invalid Ed25519 PPK private block.')
  const seed = seedPlusPub.subarray(0, 32)
  const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex')
  const der = Buffer.concat([pkcs8Prefix, seed])
  const b64 = der.toString('base64')
  const lines = b64.match(/.{1,64}/g) ?? []
  return `-----BEGIN PRIVATE KEY-----\n${lines.join('\n')}\n-----END PRIVATE KEY-----\n`
}