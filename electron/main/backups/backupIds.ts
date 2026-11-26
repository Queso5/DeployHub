/** Folder name for a completed backup (not .partial). */
export const BACKUP_ID_PATTERN = /^\d{8}-\d{6}(-\d+)?$/

const BACKUP_DIR_PATTERN = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(-\d+)?$/

export function isBackupId(id: string): boolean {
  if (!id || id.length > 64) return false
  if (/[/\\\0]/.test(id)) return false
  if (id.includes('..')) return false
  return BACKUP_ID_PATTERN.test(id)
}

export function parseBackupIdTimestamp(id: string): Date | null {
  if (!isBackupId(id)) return null
  const m = BACKUP_DIR_PATTERN.exec(id)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const h = Number(m[4])
  const mi = Number(m[5])
  const s = Number(m[6])
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s))
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d ||
    dt.getUTCHours() !== h ||
    dt.getUTCMinutes() !== mi ||
    dt.getUTCSeconds() !== s
  ) {
    return null
  }
  return dt
}

export function formatBackupId(date: Date, collisionSuffix?: number): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const base = `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  if (collisionSuffix != null && collisionSuffix >= 2) return `${base}-${collisionSuffix}`
  return base
}

export function isPartialBackupDirName(name: string): boolean {
  return name.endsWith('.partial')
}

export function backupDirNameFromPartial(partialName: string): string | null {
  if (!partialName.endsWith('.partial')) return null
  const base = partialName.slice(0, -'.partial'.length)
  return isBackupId(base) ? base : null
}