import { useId, useState } from 'react'
import type { ProjectEnvironment, SavedProject } from '@shared/types'
import { effectiveProjectName, ensureProjectEnvironments } from '@shared/types'
import { Modal, ModalActions } from './Modal'

type Props = {
  project: SavedProject
  initialEnvironmentId?: string
  closing?: boolean
  onClose: () => void
  onContinue: (environmentId: string) => void
}

export function ChooseDeployEnvironmentModal({
  project,
  initialEnvironmentId,
  closing,
  onClose,
  onContinue
}: Props) {
  const envs = ensureProjectEnvironments(project).environments ?? []
  const defaultId =
    (initialEnvironmentId && envs.some((e) => e.id === initialEnvironmentId)
      ? initialEnvironmentId
      : envs[0]?.id) ?? ''
  const [selectedId, setSelectedId] = useState(defaultId)
  const groupId = useId()

  const name = effectiveProjectName(project)

  return (
    <Modal title="Choose an environment" onClose={onClose} closing={closing}>
      <p className="text-muted text-sm">
        Select where <strong>{name}</strong> should deploy. You will review targets on the next step.
      </p>
      <div
        className="deploy-env-choose-list"
        role="radiogroup"
        aria-labelledby={groupId}
        id={groupId}
      >
        {envs.map((env) => (
          <EnvironmentChoiceRow
            key={env.id}
            env={env}
            checked={env.id === selectedId}
            onSelect={() => setSelectedId(env.id)}
          />
        ))}
      </div>
      <ModalActions>
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!selectedId}
          onClick={() => onContinue(selectedId)}
        >
          Continue
        </button>
      </ModalActions>
    </Modal>
  )
}

function EnvironmentChoiceRow({
  env,
  checked,
  onSelect
}: {
  env: ProjectEnvironment
  checked: boolean
  onSelect: () => void
}) {
  const inputId = useId()
  return (
    <label className={`deploy-env-choose-row${checked ? ' deploy-env-choose-row-selected' : ''}`} htmlFor={inputId}>
      <input
        id={inputId}
        type="radio"
        className="deploy-env-choose-radio"
        name="deploy-environment"
        checked={checked}
        onChange={onSelect}
      />
      <span className="deploy-env-choose-row-text">
        <span className="deploy-env-choose-name">{env.name}</span>
        <span className="deploy-env-choose-config" title={env.configRelPath}>
          {env.configRelPath}
        </span>
      </span>
    </label>
  )
}