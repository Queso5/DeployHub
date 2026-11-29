import { useState } from 'react'
import type { FolderDeploySelection } from '@shared/deployConfigGenerator'
import { Modal, ModalActions } from './Modal'

type Props = {
  projectName: string
  folders: string[]
  suggestions: Record<string, boolean>
  closing?: boolean
  onClose: () => void
  onCreated: (savedPath: string | null) => void
}

export function ConfigWizardModal({
  projectName,
  folders,
  suggestions,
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
    const selections: FolderDeploySelection[] = rows
    if (!selections.length) {
      onClose()
      return
    }
    const json = await window.deployHub.config.generate(selections)
    const path = await window.deployHub.dialog.saveJson('deploy.config.json', json)
    onCreated(path)
    onClose()
  }

  return (
    <Modal title={`Set up deploy.config.json — ${projectName}`} onClose={onClose} closing={closing}>
      <p className="text-muted text-sm">
        Select folders to include and mark each as Frontend or Backend. Edit host, remotePath, and pm2 names after saving.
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
        ))}
      </div>
      <ModalActions>
        <button type="button" className="btn" onClick={onClose}>
          Skip
        </button>
        <button type="button" className="btn btn-primary" onClick={create}>
          Create config
        </button>
      </ModalActions>
    </Modal>
  )
}