import { describe, it, expect } from 'vitest'
import { createHostVerifier } from './hostVerifier'
import { fingerPrintSha256 } from './hostKey'

describe('hostVerifier', () => {
  const sampleKey = Buffer.from([0, 0, 0, 7, ...Buffer.from('ssh-rsa'), 0, 0, 0, 1, 0])

  it('refuses mismatch in interactive mode', () => {
    const knownHosts: Record<string, string> = { 'h:22': 'old' }
    const { verifier, state } = createHostVerifier({
      host: 'h',
      port: 22,
      knownHosts,
      mode: 'interactive'
    })
    expect(verifier(sampleKey)).toBe(false)
    expect(state.mismatch).toBe(true)
  })

  it('requires trust for unknown host in interactive mode', () => {
    const knownHosts: Record<string, string> = {}
    const { verifier, state } = createHostVerifier({
      host: 'h',
      port: 22,
      knownHosts,
      mode: 'interactive'
    })
    expect(verifier(sampleKey)).toBe(false)
    expect(state.trustRequired).toBe(true)
    expect(state.fingerprintRaw).toBe(fingerPrintSha256(sampleKey))
  })

  it('auto-trusts on deploy mode', () => {
    const knownHosts: Record<string, string> = {}
    const { verifier } = createHostVerifier({
      host: 'h',
      port: 22,
      knownHosts,
      mode: 'deploy-auto-trust'
    })
    expect(verifier(sampleKey)).toBe(true)
    expect(knownHosts['h:22']).toBeTruthy()
  })

  it('does not silently replace trusted fingerprint', () => {
    const knownHosts: Record<string, string> = { 'h:22': 'saved' }
    const { verifier } = createHostVerifier({
      host: 'h',
      port: 22,
      knownHosts,
      mode: 'deploy-auto-trust'
    })
    verifier(sampleKey)
    expect(knownHosts['h:22']).toBe('saved')
  })
})