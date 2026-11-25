import { Client } from 'ssh2'
import { loadPrivateKeyForSsh2 } from './ppkKey'
import { createHostVerifier } from './hostVerifier'
import { hostId, formatFingerprintOpenSsh } from './hostKey'

export type SshTestStatus =
  | 'connected'
  | 'authentication_failed'
  | 'host_unreachable'
  | 'connection_timeout'
  | 'host_key_mismatch'
  | 'host_key_unknown'
  | 'invalid_private_key'
  | 'incorrect_passphrase'
  | 'unsupported_key_format'
  | 'error'

export interface SshTestConnectionParams {
  host: string
  port: number
  username: string
  keyPath: string
  passphrase: string
  knownHosts: Record<string, string>
  trustNewHost?: boolean
  onKnownHostsChanged?: (hosts: Record<string, string>) => void
}

export interface SshTestConnectionResult {
  status: SshTestStatus
  host: string
  port: number
  username: string
  authMethod: string
  fingerprintRaw: string | null
  fingerprintDisplay: string | null
  hostKeyAlgorithm: string | null
  trustStatus: 'trusted' | 'untrusted' | 'mismatch' | 'new'
  remoteUser: string | null
  durationMs: number
  errorMessage: string | null
}

const READY_TIMEOUT = 20_000
const OVERALL_TIMEOUT = 25_000

function classifyError(message: string): SshTestStatus {
  const m = message.toLowerCase()
  if (/passphrase|bad decrypt|bad passphrase|cannot decode/.test(m)) return 'incorrect_passphrase'
  if (/private key|key format|ppk|pem/.test(m)) return 'invalid_private_key'
  if (/timed out|timeout|etimedout/.test(m)) return 'connection_timeout'
  if (/econnrefused|unreachable|enotfound|ehostunreach|enetunreach/.test(m)) return 'host_unreachable'
  if (/authentication|auth fail|permission denied/.test(m)) return 'authentication_failed'
  return 'error'
}

export async function testSshConnection(params: SshTestConnectionParams): Promise<SshTestConnectionResult> {
  const started = Date.now()
  const base = {
    host: params.host.trim(),
    port: params.port || 22,
    username: params.username.trim(),
    authMethod: 'publickey',
    fingerprintRaw: null as string | null,
    fingerprintDisplay: null as string | null,
    hostKeyAlgorithm: null as string | null,
    trustStatus: 'untrusted' as SshTestConnectionResult['trustStatus'],
    remoteUser: null as string | null,
    durationMs: 0,
    errorMessage: null as string | null
  }

  if (!base.host || !base.username) {
    return {
      ...base,
      status: 'error',
      durationMs: Date.now() - started,
      errorMessage: 'Host and username are required.'
    }
  }

  if (!params.keyPath?.trim()) {
    return {
      ...base,
      status: 'invalid_private_key',
      durationMs: Date.now() - started,
      errorMessage: 'No SSH key selected.'
    }
  }

  let privateKey: string | Buffer
  try {
    privateKey = await loadPrivateKeyForSsh2(params.keyPath, params.passphrase ?? '')
  } catch (e) {
    const msg = (e as Error).message
    return {
      ...base,
      status: classifyError(msg),
      durationMs: Date.now() - started,
      errorMessage: msg
    }
  }

  const knownHosts = { ...params.knownHosts }
  const hostVerifier = createHostVerifier({
    host: base.host,
    port: base.port,
    knownHosts,
    mode: 'interactive',
    trustNewHost: !!params.trustNewHost,
    onKnownHostsChanged: params.onKnownHostsChanged
  })

  return new Promise((resolve) => {
    const ssh = new Client()
    let settled = false
    const finish = (result: SshTestConnectionResult) => {
      if (settled) return
      settled = true
      clearTimeout(overallTimer)
      try {
        ssh.end()
      } catch {
        /* ignore */
      }
      ssh.removeAllListeners()
      resolve(result)
    }

    const overallTimer = setTimeout(() => {
      finish({
        ...base,
        status: 'connection_timeout',
        durationMs: Date.now() - started,
        errorMessage: 'Connection timed out.'
      })
    }, OVERALL_TIMEOUT)

    ssh.on('ready', () => {
      ssh.exec('whoami', (err, stream) => {
        if (err) {
          finish({
            ...base,
            status: 'error',
            fingerprintRaw: hostVerifier.state.fingerprintRaw,
            fingerprintDisplay: hostVerifier.state.fingerprintDisplay,
            hostKeyAlgorithm: hostVerifier.state.hostKeyAlgorithm ?? null,
            trustStatus: resolveTrust(hostVerifier),
            durationMs: Date.now() - started,
            errorMessage: err.message
          })
          return
        }
        let out = ''
        stream.on('data', (d: Buffer) => {
          out += d.toString('utf8')
        })
        stream.on('close', () => {
          finish({
            ...base,
            status: 'connected',
            fingerprintRaw: hostVerifier.state.fingerprintRaw,
            fingerprintDisplay: hostVerifier.state.fingerprintDisplay,
            hostKeyAlgorithm: hostVerifier.state.hostKeyAlgorithm ?? null,
            trustStatus: resolveTrust(hostVerifier),
            remoteUser: out.trim() || base.username,
            durationMs: Date.now() - started,
            errorMessage: null
          })
        })
      })
    })

    ssh.on('error', (err) => {
      const fpRaw = hostVerifier.state.fingerprintRaw
      const fpDisp = hostVerifier.state.fingerprintDisplay
      if (hostVerifier.state.mismatch) {
        finish({
          ...base,
          status: 'host_key_mismatch',
          fingerprintRaw: fpRaw,
          fingerprintDisplay: fpDisp,
          hostKeyAlgorithm: hostVerifier.state.hostKeyAlgorithm ?? null,
          trustStatus: 'mismatch',
          durationMs: Date.now() - started,
          errorMessage: `Host key does not match saved fingerprint for ${hostId(base.host, base.port)}.`
        })
        return
      }
      if (hostVerifier.state.trustRequired) {
        finish({
          ...base,
          status: 'host_key_unknown',
          fingerprintRaw: fpRaw,
          fingerprintDisplay: fpDisp ?? (fpRaw ? formatFingerprintOpenSsh(fpRaw) : null),
          hostKeyAlgorithm: hostVerifier.state.hostKeyAlgorithm ?? null,
          trustStatus: 'new',
          durationMs: Date.now() - started,
          errorMessage: 'Unknown server host key. Review fingerprint and trust before continuing.'
        })
        return
      }
      finish({
        ...base,
        status: classifyError(err.message),
        fingerprintRaw: fpRaw,
        fingerprintDisplay: fpDisp,
        hostKeyAlgorithm: hostVerifier.state.hostKeyAlgorithm ?? null,
        trustStatus: resolveTrust(hostVerifier),
        durationMs: Date.now() - started,
        errorMessage: err.message
      })
    })

    ssh.connect({
      host: base.host,
      port: base.port,
      username: base.username,
      privateKey,
      passphrase: params.passphrase || undefined,
      readyTimeout: READY_TIMEOUT,
      hostVerifier: hostVerifier.verifier
    })
  })
}

function resolveTrust(handle: ReturnType<typeof createHostVerifier>): SshTestConnectionResult['trustStatus'] {
  if (handle.state.mismatch) return 'mismatch'
  if (handle.state.trustRequired) return 'new'
  return 'trusted'
}