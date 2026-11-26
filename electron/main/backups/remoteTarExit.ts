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
export { resolveExecStreamClose } from '@shared/sshExecStream'