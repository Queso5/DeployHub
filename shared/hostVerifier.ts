import { fingerPrintSha256, hostId, formatFingerprintOpenSsh } from './hostKey'

export type HostTrustMode = 'deploy-auto-trust' | 'interactive'

export interface HostVerifierState {
  hostKeyAlgorithm?: string
  fingerprintRaw: string | null
  fingerprintDisplay: string | null
  trustRequired: boolean
  mismatch: boolean
}

export interface HostVerifierHandle {
  verifier: (key: Buffer) => boolean
  state: HostVerifierState
  hostKeyId: string
}

export function createHostVerifier(options: {
  host: string
  port: number
  knownHosts: Record<string, string>
  mode: HostTrustMode
  /** When true, unknown host keys are accepted and persisted (connection test after user confirmed). */
  trustNewHost?: boolean
  onKnownHostsChanged?: (hosts: Record<string, string>) => void
  log?: (line: string) => void
}): HostVerifierHandle {
  const id = hostId(options.host, options.port)
  const state: HostVerifierState = {
    fingerprintRaw: null,
    fingerprintDisplay: null,
    trustRequired: false,
    mismatch: false
  }

  const verifier = (key: Buffer): boolean => {
    const fp = fingerPrintSha256(key)
    state.fingerprintRaw = fp
    state.fingerprintDisplay = formatFingerprintOpenSsh(fp)
    state.hostKeyAlgorithm = detectHostKeyType(key)

    const known = options.knownHosts[id]
    if (known) {
      if (known !== fp) {
        state.mismatch = true
        options.log?.(`✖ Server fingerprint CHANGED since last time. Connection refused.`)
        return false
      }
      return true
    }

    if (options.mode === 'deploy-auto-trust') {
      options.knownHosts[id] = fp
      options.onKnownHostsChanged?.({ ...options.knownHosts })
      options.log?.(`First connection to ${id}: fingerprint saved (${state.fingerprintDisplay}).`)
      return true
    }

    if (options.trustNewHost) {
      options.knownHosts[id] = fp
      options.onKnownHostsChanged?.({ ...options.knownHosts })
      return true
    }

    state.trustRequired = true
    return false
  }

  return { verifier, state, hostKeyId: id }
}

function detectHostKeyType(hostKey: Buffer): string {
  try {
    const len = hostKey.readUInt32BE(0)
    const type = hostKey.subarray(4, 4 + len).toString('ascii')
    return type || 'unknown'
  } catch {
    return 'unknown'
  }
}
