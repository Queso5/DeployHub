import { useEffect, useId, useState } from 'react'
import type { SavedProject } from '@shared/types'
import { effectiveProjectName } from '@shared/types'

export type ProjectDraft = SavedProject & { passphraseInput: string }

export function projectListTitle(draft: ProjectDraft): string {
  const name = draft.displayName.trim()
  return name || 'New project'
}

type Props = {
  draft: ProjectDraft
  onChange: (draft: ProjectDraft) => void
  onSave: () => void
  onRemove: () => void
}

export function ProjectSettingsDetail({ draft, onChange, onSave, onRemove }: Props) {
  const [status, setStatus] = useState('')
  const [statusIsError, setStatusIsError] = useState(false)
  const [managedKeys, setManagedKeys] = useState<{ id: string; name: string; privateKeyPath: string }[]>([])
  const idDisplay = useId()
  const idProjectPath = useId()
  const idSshKey = useId()
  const idKeyPath = useId()
  const idUser = useId()
  const idPassphrase = useId()

  const title = effectiveProjectName(draft)
  const pathLabel = draft.projectPath || 'No folder selected'

  useEffect(() => {
    window.deployHub.sshKeys.list().then((r) => {
      setManagedKeys(r.keys.map((k) => ({ id: k.id, name: k.name, privateKeyPath: k.privateKeyPath })))
    })
  }, [])

  useEffect(() => {
    const refresh = async () => {
      const path = draft.projectPath.trim()
      if (!path) {
        setStatus('Choose a folder that contains deploy.config.json.')
        setStatusIsError(false)
        return
      }
      const st = await window.deployHub.deploy.configStatus(path)
      if (!st.ok) {
        setStatus(st.error ?? 'No deploy.config.json in this folder.')
        setStatusIsError(true)
        return
      }
      setStatus(st.summary ?? 'OK')
      setStatusIsError(false)
    }
    refresh()
  }, [draft.projectPath])

  return (
    <article className="project-settings-detail">
      <header className="project-settings-detail-header">
        <h2 className="deploy-detail-title" title={title}>
          {title}
        </h2>
        <p className="deploy-detail-path" title={draft.projectPath || undefined}>
          {pathLabel}
        </p>
        <p
          className={statusIsError ? 'callout callout-danger callout-inline' : 'field-hint project-settings-status'}
          role={statusIsError ? 'alert' : 'status'}
          title={status}
        >
          {status}
        </p>
      </header>
      <div className="project-settings-form-wrap">
        <div className="form-grid">
          <label htmlFor={idDisplay}>
            Display name
            <input
              id={idDisplay}
              value={draft.displayName}
              aria-invalid={statusIsError || undefined}
              onChange={(e) => onChange({ ...draft, displayName: e.target.value })}
            />
          </label>
          <label htmlFor={idProjectPath}>
            Project folder
            <LinkField
              inputId={idProjectPath}
              invalid={statusIsError}
              value={draft.projectPath}
              browseLabel="Browse…"
              onBrowse={async () => {
                const p = await window.deployHub.dialog.openFolder()
                if (p) onChange({ ...draft, projectPath: p, displayName: draft.displayName || p.split(/[/\\]/).pop() || '' })
              }}
              onChange={(v) => onChange({ ...draft, projectPath: v })}
            />
          </label>
          <label htmlFor={idSshKey}>
            SSH key (library)
            <select
              id={idSshKey}
              value={draft.sshKeyId ?? ''}
              onChange={(e) => {
                const id = e.target.value || null
                const rec = managedKeys.find((k) => k.id === id)
                onChange({
                  ...draft,
                  sshKeyId: id,
                  keyPath: rec?.privateKeyPath ?? draft.keyPath
                })
              }}
            >
              <option value="">— Legacy path / custom file —</option>
              {managedKeys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor={idKeyPath}>
            SSH private key path (.ppk / .pem)
            <LinkField
              inputId={idKeyPath}
              value={draft.keyPath}
              browseLabel="Choose key…"
              onBrowse={async () => {
                const p = await window.deployHub.dialog.openKeyFile()
                if (p) onChange({ ...draft, keyPath: p, sshKeyId: null })
              }}
              onChange={(v) => onChange({ ...draft, keyPath: v, sshKeyId: null })}
            />
          </label>
          <label htmlFor={idUser}>
            SSH user
            <input
              id={idUser}
              value={draft.defaultUser}
              onChange={(e) => onChange({ ...draft, defaultUser: e.target.value })}
            />
          </label>
          <label htmlFor={idPassphrase}>
            Key passphrase (optional)
            <input
              id={idPassphrase}
              type="password"
              value={draft.passphraseInput}
              placeholder="Leave blank to keep saved passphrase"
              onChange={(e) => onChange({ ...draft, passphraseInput: e.target.value })}
            />
          </label>
        </div>
      </div>
      <div className="detail-form-footer">
        <button type="button" className="btn btn-primary" onClick={onSave}>
          Save
        </button>
        <button type="button" className="btn btn-danger" onClick={onRemove}>
          Remove
        </button>
      </div>
    </article>
  )
}

function LinkField({
  inputId,
  value,
  onChange,
  onBrowse,
  browseLabel,
  invalid
}: {
  inputId: string
  value: string
  onChange: (v: string) => void
  onBrowse: () => void
  browseLabel: string
  invalid?: boolean
}) {
  return (
    <div className="row">
      <input
        id={inputId}
        className="row-grow"
        value={value}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      <button type="button" className="btn" onClick={onBrowse}>
        {browseLabel}
      </button>
    </div>
  )
}