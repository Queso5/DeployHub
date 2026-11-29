import { useState } from 'react'
import type { FolderDeploySelection } from '@shared/deployConfigGenerator'
import { Modal, ModalActions } from './Modal'

export type ConfigWizardResult = { savedPath: string | null; generatedJson?: string }

type Props = {
  projectName: string
  envName?: string
  projectPath: string
  /** Omit for bootstrap (folders before first environment). */
  configRelPath?: string
  folders: string[]
  suggestions: Record<string, boolean>
  /** Folders first, then environment setup — do not write config until env name is chosen. */
  bootstrap?: boolean
  closing?: boolean
  onClose: () => void
  onCreated: (result: ConfigWizardResult) => void
}

export function ConfigWizardModal({
  projectName,
  envName,
  projectPath,
  configRelPath,
  folders,
  suggestions,
  bootstrap = false,
  closing,
  onClose,
  onCreated
}: Props) {
  const [rows, setRows] = useState(() =>
    folders.map((f) => ({
      folderName: f,
      included: true,
      isFrontend: suggestions[f] ?? false
    }))
  )

  const create = async () => {
    const selections: FolderDeploySelection[] = rows.filter((r) => r.included)
    if (!selections.length) {
      onClose()
      return
    }
    const json = await window.deployHub.config.generate(selections)
    if (bootstrap) {
      onCreated({ savedPath: null, generatedJson: json })
      return
    }
    if (!configRelPath) {
      onCreated({ savedPath: null })
      onClose()
      return
    }
    const write = await window.deployHub.env.writeConfig(projectPath, configRelPath, json)
    if (!write.ok) {
      onCreated({ savedPath: null })
      onClose()
      return
    }
    onCreated({ savedPath: `${projectPath}/${configRelPath}` })
    onClose()
  }

  const fileLabel = configRelPath?.split(/[/\\]/).pop() ?? configRelPath
  const title = bootstrap
    ? `Select deploy folders — ${projectName}`
    : `Set up ${fileLabel}${envName ? ` — ${envName}` : ''}`
  return (
    <Modal title={title} onClose={onClose} closing={closing}>
      <p className="text-muted text-sm">
        {bootstrap
          ? 'Choose which subfolders to deploy. You will name the environment and config file in the next step.'
          : 'Select folders to include and mark each as Frontend or Backend. Skip keeps your current config file. Edit host, remotePath, and pm2 names in the JSON after saving.'}
      </p>
      <div className="stack wizard-rows">
        {rows.map((row, i) => (
          <div key={row.folderName} className="wizard-row">
            <input
              type="checkbox"
              checked={row.included}
              onChange={(e) => {
                const next = [...rows]
                next[i] = { ...row, included: e.target.checked }
                setRows(next)
              }}
            />
            <span>{row.folderName}</span>
            <div className="field-chevron-wrap">
              <select
                className="field"
                value={row.isFrontend ? 'fe' : 'be'}
                onChange={(e) => {
                  const next = [...rows]
                  next[i] = { ...row, isFrontend: e.target.value === 'fe' }
                  setRows(next)
                }}
              >
                <option value="fe">Frontend</option>
                <option value="be">Backend</option>
              </select>
            </div>
          </div>
        ))}
      </div>
      <ModalActions>
        <button type="button" className="btn" onClick={onClose}>
          Skip
        </button>
        <button type="button" className="btn btn-primary" onClick={create}>
          {bootstrap ? 'Continue' : 'Create config'}
        </button>
      </ModalActions>
    </Modal>
  )
}