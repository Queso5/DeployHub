import type { AppSettings, SavedProject } from './types'
import { existsSync } from 'fs'

export function resolveProjectKeyPath(project: SavedProject, settings: AppSettings): string {
  if (project.sshKeyId?.trim()) {
    const rec = settings.sshKeys?.find((k) => k.id === project.sshKeyId)
    if (rec?.privateKeyPath) return rec.privateKeyPath
  }
  return project.keyPath?.trim() ?? ''
}

export function resolveProjectPassphrase(
  project: SavedProject,
  settings: AppSettings,
  runtimePassphrase: string,
  decrypt: (stored: string | null | undefined) => string
): string {
  if (runtimePassphrase?.trim()) return runtimePassphrase
  if (project.sshKeyId?.trim()) {
    const rec = settings.sshKeys?.find((k) => k.id === project.sshKeyId)
    if (rec?.protectedPassphrase) return decrypt(rec.protectedPassphrase)
  }
  return decrypt(project.protectedPassphrase)
}

export function projectsUsingKey(settings: AppSettings, keyId: string): string[] {
  return settings.projects
    .filter((p) => p.sshKeyId === keyId || (p.sshKeyId && p.sshKeyId === keyId))
    .map((p) => (p.displayName?.trim() ? p.displayName.trim() : p.projectPath || p.id))
}

export function validateProjectKeyReady(project: SavedProject, settings: AppSettings): string | null {
  const path = resolveProjectKeyPath(project, settings)
  if (!path) return 'No SSH key configured for this project.'
  if (!existsSync(path)) return 'Private key file not found.'
  return null
}