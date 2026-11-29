import type { DeployConfig, SavedProject } from '@shared/types'
import { effectiveProjectName } from '@shared/types'
import { Modal, ModalActions } from './Modal'

type Props = {
  project: SavedProject
  config: DeployConfig
  branch: string
  dirty: boolean
  closing?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDeployModal({
  project,
  config,
  branch,
  dirty,
  closing,
  onConfirm,
  onCancel
}: Props) {
  if (dirty) {
    return (
      <Modal title="Deploy blocked" onClose={onCancel} closing={closing}>
        <p className="callout callout-danger" role="alert">
          <strong>{effectiveProjectName(project)}</strong> has uncommitted changes. Commit, discard,
          or stash your work before deploying so production matches a known revision.
        </p>
        <ModalActions>
          <button type="button" className="btn btn-primary" onClick={onCancel}>
            OK
          </button>
        </ModalActions>
      </Modal>
    )
  }

  const body = `Project:    ${effectiveProjectName(project)}
Branch:     ${branch}
Server:     ${config.host}
Frontends:  ${config.frontends.map((f) => f.local).join(', ') || '—'}
Backends:   ${config.backends.map((b) => b.local).join(', ') || '—'}`

  return (
    <Modal title="Confirm deployment" onClose={onCancel} closing={closing}>
      <p className="text-muted text-sm">Review targets before continuing. Cancel closes this dialog without deploying.</p>
      <pre>{body}</pre>
      <ModalActions>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" onClick={onConfirm}>
          Continue
        </button>
      </ModalActions>
    </Modal>
  )
}