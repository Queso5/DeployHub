import { join } from 'path'
import { homedir } from 'os'
import { mkdirSync, existsSync, realpathSync } from 'fs'

export function deployHubDataDir(): string {
  const base = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  return join(base, 'DeployHub')
}

export function sshKeysDirectory(): string {
  const dir = join(deployHubDataDir(), 'ssh-keys')
  mkdirSync(dir, { recursive: true })
  return dir
}

export function sanitizeKeySlug(name: string): string {
  const slug = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 48)
  return slug || 'key'
}

/** Reject paths outside DeployHub data or explicit user import source (must be resolved real paths). */
export function isPathUnderAllowedKeyRoot(absPath: string): boolean {
  try {
    const resolved = realpathSync(absPath)
    const keysDir = realpathSync(sshKeysDirectory())
    return resolved === keysDir || resolved.startsWith(keysDir + (process.platform === 'win32' ? '\\' : '/'))
  } catch {
    return false
  }
}

export function assertNoPathTraversal(segment: string): void {
  if (!segment || segment.includes('..') || /[<>:"|?*]/.test(segment)) {
    throw new Error('Invalid key name or path segment.')
  }
}

export function managedKeyFilePaths(slug: string, algorithm: 'ed25519' | 'rsa4096'): {
  privatePath: string
  publicPath: string
  baseName: string
} {
  assertNoPathTraversal(slug)
  const suffix = algorithm === 'ed25519' ? 'ed25519' : 'rsa4096'
  const baseName = `deployhub_${slug}_${suffix}`
  const dir = sshKeysDirectory()
  return {
    baseName,
    privatePath: join(dir, baseName),
    publicPath: join(dir, `${baseName}.pub`)
  }
}

export function keyFileExists(path: string): boolean {
  return existsSync(path)
}