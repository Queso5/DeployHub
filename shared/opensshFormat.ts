import { createHash, createPrivateKey, createPublicKey, type KeyObject } from 'crypto'

function packString(s: string | Buffer): Buffer {
  const body = typeof s === 'string' ? Buffer.from(s, 'utf8') : s
  const len = Buffer.alloc(4)
  len.writeUInt32BE(body.length, 0)
  return Buffer.concat([len, body])
}

export function publicKeyOpenSshLine(
  privateKeyPem: string,
  passphrase: string,
  comment: string
): { line: string; fingerprintDisplay: string; algorithm: string } {
  const priv = createPrivateKey(
    passphrase ? { key: privateKeyPem, passphrase, format: 'pem' } : { key: privateKeyPem, format: 'pem' }
  )
  const pub = createPublicKey(priv)
  const jwk = pub.export({ format: 'jwk' }) as JsonWebKey
  const keyType = pub.asymmetricKeyType

  let wire: Buffer
  let algorithm: string

  if (keyType === 'ed25519' && jwk.x) {
    algorithm = 'ed25519'
    const raw = Buffer.from(jwk.x, 'base64url')
    wire = Buffer.concat([packString('ssh-ed25519'), packString(raw)])
  } else if (keyType === 'rsa' && jwk.n && jwk.e) {
    algorithm = 'rsa4096'
    const e = Buffer.from(jwk.e, 'base64url')
    const n = Buffer.from(jwk.n, 'base64url')
    wire = Buffer.concat([packString('ssh-rsa'), packString(n), packString(e)])
  } else {
    throw new Error(`Unsupported key type for OpenSSH export: ${keyType ?? 'unknown'}`)
  }

  const b64 = wire.toString('base64')
  const line = `${keyType === 'ed25519' ? 'ssh-ed25519' : 'ssh-rsa'} ${b64} ${comment}`.trim()
  const fpRaw = createHash('sha256').update(wire).digest('base64')
  const fingerprintDisplay = `SHA256:${fpRaw.replace(/=+$/, '')}`
  return { line, fingerprintDisplay, algorithm }
}

export function detectPrivateKeyAlgorithm(privateKeyPem: string, passphrase: string): 'ed25519' | 'rsa4096' | 'other' {
  try {
    const priv = createPrivateKey(
      passphrase ? { key: privateKeyPem, passphrase, format: 'pem' } : { key: privateKeyPem, format: 'pem' }
    )
    const pub = createPublicKey(priv)
    if (pub.asymmetricKeyType === 'ed25519') return 'ed25519'
    if (pub.asymmetricKeyType === 'rsa') {
      const jwk = pub.export({ format: 'jwk' }) as JsonWebKey
      const n = jwk.n ? Buffer.from(jwk.n, 'base64url') : Buffer.alloc(0)
      return n.length >= 256 ? 'rsa4096' : 'rsa4096'
    }
    return 'other'
  } catch {
    return 'other'
  }
}

export function tryParsePublicKeyAlgorithm(key: KeyObject): string {
  const t = key.asymmetricKeyType
  if (t === 'ed25519') return 'ed25519'
  if (t === 'rsa') return 'rsa'
  return t ?? 'unknown'
}