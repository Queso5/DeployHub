import { createHash } from 'crypto'

const SLUG_SAFE = /[^a-z0-9._-]+/g

export function sanitizeSlugPart(input: string): string {
  const lower = input.trim().toLowerCase()
  const replaced = lower.replace(SLUG_SAFE, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '')
  const trimmed = replaced.slice(0, 48)
  return trimmed || 'item'
}

export function shortHash(id: string): string {
  return createHash('sha256').update(id, 'utf8').digest('hex').slice(0, 8)
}

export function projectSlug(projectId: string, displayName: string): string {
  const base = sanitizeSlugPart(displayName || 'project')
  return `${base}-${shortHash(projectId)}`
}

export function targetSlug(targetKey: string, label: string): string {
  const base = sanitizeSlugPart(label || 'target')
  return `${base}-${shortHash(targetKey)}`
}

/** Stable key for a deploy target (remote path + kind). */
export function targetKey(kind: 'backend' | 'frontend', remotePath: string, localLabel: string): string {
  return `${kind}:${remotePath}:${localLabel}`
}