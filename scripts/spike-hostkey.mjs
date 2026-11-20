/** Verify SHA-256 host key format matches SSH.NET FingerPrintSHA256 (base64). */
import { createHash } from 'crypto'
import { readFileSync } from 'fs'

function fingerPrintSha256(hostKey) {
  return createHash('sha256').update(hostKey).digest('base64')
}

// Sample 32-byte blob — only checks algorithm alignment with WinUI settings.json.
const sample = Buffer.alloc(32, 7)
console.log('sample fingerprint:', fingerPrintSha256(sample))
console.log('(Compare with knownHosts values in %AppData%\\DeployHub\\settings.json)')