import { describe, it, expect, afterEach } from 'vitest'
import { existsSync, unlinkSync, readFileSync } from 'fs'
import { generateSshKey } from './sshKeyService'
import { loadPrivateKeyForSsh2 } from './ppkKey'
import { publicKeyOpenSshLine } from './opensshFormat'

const created: string[] = []

afterEach(() => {
  for (const p of created) {
    try {
      if (existsSync(p)) unlinkSync(p)
      if (existsSync(p + '.pub')) unlinkSync(p + '.pub')
    } catch {
      /* ignore */
    }
  }
  created.length = 0
})

describe('ssh key generation', () => {
  it('generates Ed25519 key pair', async () => {
    const name = `test_${Date.now()}`
    const { record, publicKeyLine } = generateSshKey(
      { name, algorithm: 'ed25519', comment: 'test' },
      []
    )
    created.push(record.privateKeyPath)
    expect(existsSync(record.privateKeyPath)).toBe(true)
    expect(publicKeyLine.startsWith('ssh-ed25519 ')).toBe(true)
    const pem = readFileSync(record.privateKeyPath, 'utf8')
    await loadPrivateKeyForSsh2(record.privateKeyPath, '')
    const meta = publicKeyOpenSshLine(pem, '', 'test')
    expect(meta.fingerprintDisplay).toMatch(/^SHA256:/)
  })

  it('generates RSA 4096 key pair', async () => {
    const name = `rsa_${Date.now()}`
    const { record } = generateSshKey({ name, algorithm: 'rsa4096' }, [])
    created.push(record.privateKeyPath)
    const pem = readFileSync(record.privateKeyPath, 'utf8')
    expect(pem.includes('PRIVATE KEY')).toBe(true)
    await loadPrivateKeyForSsh2(record.privateKeyPath, '')
  })

  it('rejects duplicate names', () => {
    const existing = [
      {
        id: '1',
        name: 'Dup',
        algorithm: 'ed25519' as const,
        privateKeyPath: '',
        publicKeyPath: '',
        createdAt: ''
      }
    ]
    expect(() => generateSshKey({ name: 'dup', algorithm: 'ed25519' }, existing)).toThrow(/already exists/)
  })
})