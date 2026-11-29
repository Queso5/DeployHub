import { useMemo } from 'react'
import type { UpdateStateEvent } from '@shared/updateIpc'
import { Modal, ModalActions } from './Modal'

type VisibleState = Extract<
  UpdateStateEvent,
  { phase: 'available' | 'downloading' | 'ready' | 'error' }
>

type Props = {
  state: VisibleState
  onClose: () => void
  onDownload: () => void
  onInstall: () => void
  onRetryCheck: () => void
}

function modalTitle(phase: VisibleState['phase']): string {
  switch (phase) {
    case 'available':
      return 'Update available'
    case 'downloading':
      return 'Downloading update'
    case 'ready':
      return 'Update ready'
    case 'error':
      return 'Update failed'
    default:
      return 'Update'
  }
}

export function UpdateAvailableModal({
  state,
  onClose,
  onDownload,
  onInstall,
  onRetryCheck
}: Props) {
  const title = modalTitle(state.phase)
  const dismissible = state.phase === 'available' || state.phase === 'error'

  const percentLabel = useMemo(() => {
    if (state.phase !== 'downloading') return ''
    const n = Math.round(state.percent)
    return `${n}%`
  }, [state])

  return (
    <Modal
      title={title}
      onClose={onClose}
      dismissible={dismissible}
      closeOnBackdrop={dismissible}
    >
      {state.phase === 'available' && (
        <>
          <p className="text-muted text-sm">
            A new version of DeployHub is available. Your current version is{' '}
            <strong>{state.currentVersion}</strong>; the release is{' '}
            <strong>{state.version}</strong>.
          </p>
          {state.releaseNotes.trim() ? (
            <>
              <p className="text-muted text-sm update-release-notes-label">Release notes</p>
              <pre className="update-release-notes">{state.releaseNotes.trim()}</pre>
            </>
          ) : (
            <p className="text-muted text-sm">No release notes were provided for this version.</p>
          )}
        </>
      )}

      {state.phase === 'downloading' && (
        <>
          <p className="text-muted text-sm">
            Downloading DeployHub {state.version ?? 'update'}… {percentLabel}
          </p>
          <div
            className="update-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(state.percent)}
            aria-label="Download progress"
          >
            <div className="update-progress-fill" style={{ width: `${Math.min(100, state.percent)}%` }} />
          </div>
        </>
      )}

      {state.phase === 'ready' && (
        <>
          <p className="text-muted text-sm">
            DeployHub <strong>{state.version}</strong> has been downloaded. Restart to finish installing.
          </p>
          {state.releaseNotes.trim() ? (
            <pre className="update-release-notes">{state.releaseNotes.trim()}</pre>
          ) : null}
        </>
      )}

      {state.phase === 'error' && (
        <p className="callout callout-danger" role="alert">
          {state.message}
        </p>
      )}

      <ModalActions>
        {state.phase === 'available' && (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Later
            </button>
            <button type="button" className="btn btn-primary" onClick={onDownload}>
              Download and install
            </button>
          </>
        )}
        {state.phase === 'downloading' && (
          <button type="button" className="btn" disabled>
            Downloading…
          </button>
        )}
        {state.phase === 'ready' && (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Restart later
            </button>
            <button type="button" className="btn btn-primary" onClick={onInstall}>
              Restart now
            </button>
          </>
        )}
        {state.phase === 'error' && (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Close
            </button>
            <button type="button" className="btn btn-primary" onClick={onRetryCheck}>
              Try again
            </button>
          </>
        )}
      </ModalActions>
    </Modal>
  )
}