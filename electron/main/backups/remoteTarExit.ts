export const REMOTE_NOTHING_TO_BACKUP = 42

export type RemoteStreamClose = {
  exitCode: number | null
  signal?: string | null
}

export type RemoteTarExitPolicyInput = {
  close: RemoteStreamClose
  archiveVerified: boolean
  onWarning?: (message: string) => void
}

export class RemoteTarExitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RemoteTarExitError'
  }
}

/** GNU tar exit 1 is often "file changed as we read it" while the archive is still usable. */
export function applyRemoteTarExitPolicy(input: RemoteTarExitPolicyInput): void {
  const { close, archiveVerified, onWarning } = input
  if (close.signal) {
    throw new RemoteTarExitError(`Remote backup tar stopped by signal ${close.signal}`)
  }
  if (close.exitCode === null || close.exitCode === undefined) {
    throw new RemoteTarExitError('Remote backup tar ended without an exit code')
  }
  if (close.exitCode === REMOTE_NOTHING_TO_BACKUP) return
  if (close.exitCode === 0) return
  if (close.exitCode === 1) {
    if (!archiveVerified) {
      throw new RemoteTarExitError('Remote backup tar exited 1 and archive verification failed')
    }
    onWarning?.(
      'Remote tar exited with code 1 (file changed as we read it); archive was verified and will be kept.'
    )
    return
  }
  if (close.exitCode >= 2) {
    throw new RemoteTarExitError(`Remote backup tar failed (exit ${close.exitCode})`)
  }
  throw new RemoteTarExitError(`Remote backup tar failed (exit ${close.exitCode})`)
}

/**
 * Resolve ssh2 exec stream completion: exit may arrive on `close` before or after stdout ends.
 * Call after the local write/hash pipeline has finished.
 */
export function resolveExecStreamClose(
  stream: NodeJS.EventEmitter & { exitCode?: number | null; signal?: string | null }
): Promise<RemoteStreamClose> {
  return new Promise((resolve) => {
    let exitCode: number | null = stream.exitCode ?? null
    let signal: string | null = stream.signal ?? null
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve({ exitCode, signal })
    }
    stream.on('exit', (code: number | null, sig?: string) => {
      exitCode = code
      signal = sig ?? null
    })
    stream.on('close', (code?: number) => {
      if (code !== undefined && exitCode === null) exitCode = code
      finish()
    })
    if ((stream as { readableEnded?: boolean }).readableEnded) {
      queueMicrotask(finish)
    }
  })
}