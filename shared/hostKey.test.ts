import { describe, it, expect } from 'vitest'
import { fingerPrintSha256, formatFingerprintOpenSsh, hostId } from './hostKey'

describe('hostKey', () => {
  it('formats OpenSSH SHA256 display', () => {
    const raw = fingerPrintSha256(Buffer.from('test-host-key'))
    expect(formatFingerprintOpenSsh(raw)).toMatch(/^SHA256:/)
    expect(formatFingerprintOpenSsh(raw).endsWith('=')).toBe(false)
  })

  it('hostId includes port', () => {
    expect(hostId('example.com', 22)).toBe('example.com:22')
  })
})