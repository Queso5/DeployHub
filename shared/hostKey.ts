import { createHash } from 'crypto'

/** Matches SSH.NET `FingerPrintSHA256` (base64 of SHA-256 over raw host key). */
export function fingerPrintSha256(hostKey: Buffer): string {
  return createHash('sha256').update(hostKey).digest('base64')
}

/** OpenSSH-style display: `SHA256:<base64>` with padding stripped from the hash portion. */
export function formatFingerprintOpenSsh(rawBase64: string): string {
  const trimmed = rawBase64.replace(/=+$/, '')
  return `SHA256:${trimmed}`
}

export function hostId(host: string, port: number): string {
  return `${host}:${port}`
}