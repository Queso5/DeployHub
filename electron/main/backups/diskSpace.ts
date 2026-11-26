import { statfsSync } from 'fs'

/** Bytes available to an unprivileged user at `path`. */
export function availableBytes(path: string): number {
  try {
    const st = statfsSync(path)
    return Number(st.bavail) * Number(st.bsize)
  } catch {
    // NOTE: fs.statfs unavailable — skip local free-space guard on this platform.
    return Number.MAX_SAFE_INTEGER
  }
}

export function assertLocalSpaceForEstimate(available: number, estimateBytes: number): void {
  if (estimateBytes <= 0) return
  if (available < estimateBytes * 2) {
    const mb = Math.ceil(estimateBytes / (1024 * 1024))
    const freeMb = Math.floor(available / (1024 * 1024))
    throw new Error(
      `Not enough local disk space for backup (need ~${mb * 2} MB free, have ~${freeMb} MB at backups location).`
    )
  }
}

export const BACKUP_SIZE_CONFIRM_BYTES = 500 * 1024 * 1024