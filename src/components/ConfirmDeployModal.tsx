import type { DeployConfig, SavedProject } from '@shared/types'
import { effectiveProjectName } from '@shared/types'
import { describeSelection } from '@shared/nodeLabels'
import { Modal, ModalActions } from './Modal'

type Props = {
  project: SavedProject
  config: DeployConfig
  branch: string
  pathVersion?: string | null
  dirty: boolean
  environmentId: string
  environmentName: string
  closing?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDeployModal({
  project,
  config,
  branch,
  pathVersion,
  dirty,
  environmentId: _environmentId,
  environmentName,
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

  const nodeLine =
    config.frontends.length > 0
      ? `Node build: ${describeSelection(project.buildNodeVersion ?? null, pathVersion)}\n`
      : ''
  const envLine = environmentName ? `Environment: ${environmentName}\n` : ''
  const body = `Project:    ${effectiveProjectName(project)}
${envLine}Branch:     ${branch}
${nodeLine}Server:     ${config.host}
Frontends:  ${config.frontends.map((f) => f.local).join(', ') || '—'}
Backends:   ${config.backends.map((b) => b.local).join(', ') || '—'}`

  return (
    <Modal title="Confirm deployment" onClose={onCancel} closing={closing}>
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