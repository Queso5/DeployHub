import { useEffect, useId, useRef, useState } from 'react'
import type { SavedProject } from '@shared/types'
import { effectiveProjectName, ensureProjectEnvironments } from '@shared/types'
import { EnvironmentTabBar } from './EnvironmentTabBar'

export type ProjectDraft = SavedProject & {
  passphraseInput: string
  /** ID of the currently selected environment tab (not persisted). */
  selectedEnvironmentId?: string
}

export function projectListTitle(draft: ProjectDraft): string {
  const name = draft.displayName.trim()
  return name || 'New project'
}

type Props = {
  draft: ProjectDraft
  onChange: (draft: ProjectDraft) => void
  onSave: () => void
  onRemove: () => void
  onAddEnvironment: () => void
  onRenameEnvironment: (envId: string, name: string) => void
  onRemoveEnvironment: (envId: string) => void
  onChangeEnvUser: (envId: string, user: string) => void
  onSelectEnvironment?: (envId: string) => void
  /** After Browse picks a folder (before Save). */
  onProjectFolderPicked?: (folderPath: string) => void
}

export function ProjectSettingsDetail({
  draft,
  onChange,
  onSave,
  onRemove,
  onAddEnvironment,
  onRenameEnvironment,
  onRemoveEnvironment,
  onChangeEnvUser,
  onSelectEnvironment,
  onProjectFolderPicked
}: Props) {
  const [status, setStatus] = useState('')
  const [statusIsError, setStatusIsError] = useState(false)
  const [managedKeys, setManagedKeys] = useState<{ id: string; name: string; privateKeyPath: string }[]>([])
  const idDisplay = useId()
  const idProjectPath = useId()
  const idSshKey = useId()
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
      const envs = draft.environments ?? []
      const activeEnv = envs.find((e) => e.id === draft.selectedEnvironmentId) ?? envs[0]
      const st = await window.deployHub.deploy.configStatus(path, activeEnv?.configRelPath)
      if (!st.ok) {
        setStatus(st.error ?? 'No deploy.config.json in this folder.')
        setStatusIsError(true)
        return
      }
      setStatus(st.summary ?? 'OK')
      setStatusIsError(false)
    }
    refresh()
  }, [draft.projectPath, draft.selectedEnvironmentId, draft.environments])

  const envs =
    draft.environments !== undefined ? draft.environments : ensureProjectEnvironments(draft).environments ?? []
  const activeEnv = envs.find((e) => e.id === draft.selectedEnvironmentId) ?? envs[0]

  useEffect(() => {
    if (draft.environments !== undefined) return
    const ensured = ensureProjectEnvironments(draft)
    onChange({
      ...ensured,
      passphraseInput: draft.passphraseInput,
      selectedEnvironmentId: ensured.environments?.[0]?.id
    })
  }, [draft.id, draft.environments, draft.passphraseInput, onChange])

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
      <div className="env-tab-bar-section">
        <span className="env-tab-bar-label">Environments</span>
        <EnvironmentTabBar
          environments={envs}
          selectedId={activeEnv?.id ?? ''}
          onSelect={(id) => {
            onSelectEnvironment?.(id)
            onChange({ ...draft, selectedEnvironmentId: id, environments: envs })
          }}
          onAdd={onAddEnvironment}
          onRename={onRenameEnvironment}
          onRemove={onRemoveEnvironment}
        />
      </div>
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
                if (!p) return
                onChange({
                  ...draft,
                  projectPath: p,
                  displayName: draft.displayName || p.split(/[/\\]/).pop() || ''
                })
                onProjectFolderPicked?.(p)
              }}
              onChange={(v) => onChange({ ...draft, projectPath: v })}
            />
          </label>
          <label htmlFor={idSshKey}>
            SSH private key (.ppk / .pem)
            <SshKeyField inputId={idSshKey} draft={draft} managedKeys={managedKeys} onChange={onChange} />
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
          {activeEnv && (
            <label htmlFor={idUser}>
              SSH user
              <input
                id={idUser}
                value={activeEnv.defaultUser}
                placeholder="e.g. deploy"
                onChange={(e) => onChangeEnvUser(activeEnv.id, e.target.value)}
              />
              <span className="field-hint env-config-path-hint" title={activeEnv.configRelPath}>
                Config: {activeEnv.configRelPath}
              </span>
            </label>
          )}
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

function SshKeyField({
  inputId,
  draft,
  managedKeys,
  onChange
}: {
  inputId: string
  draft: ProjectDraft
  managedKeys: { id: string; name: string; privateKeyPath: string }[]
  onChange: (draft: ProjectDraft) => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const linked = draft.sshKeyId ? managedKeys.find((k) => k.id === draft.sshKeyId) : undefined
  const displayValue = linked ? linked.name : draft.keyPath
  const pathTitle = linked?.privateKeyPath ?? draft.keyPath

  useEffect(() => {
    if (!menuOpen) return
    const onDocMouseDown = (e: MouseEvent) => {
      const root = wrapRef.current
      if (root && !root.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDocMouseDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const openMenu = () => {
    if (managedKeys.length > 0) setMenuOpen(true)
  }

  return (
    <div className="row">
      <div className="ssh-key-field-wrap field-chevron-wrap row-grow" ref={wrapRef}>
        <input
          id={inputId}
          value={displayValue}
          title={pathTitle || undefined}
          placeholder="Pick from library or type a path"
          role="combobox"
          aria-expanded={menuOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          onFocus={openMenu}
          onClick={openMenu}
          onChange={(e) => onChange({ ...draft, keyPath: e.target.value, sshKeyId: null })}
        />
        {menuOpen && managedKeys.length > 0 ? (
          <div id={listId} role="listbox" className="deploy-detail-menu ssh-key-field-menu" aria-label="SSH keys in library">
            {managedKeys.map((k) => (
              <button
                key={k.id}
                type="button"
                role="option"
                aria-selected={k.id === draft.sshKeyId}
                className="deploy-detail-menu-item ssh-key-field-option"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setMenuOpen(false)
                  onChange({ ...draft, sshKeyId: k.id, keyPath: k.privateKeyPath })
                }}
              >
                <span className="truncate">{k.name}</span>
                <span className="field-hint truncate ssh-key-field-option-path">{k.privateKeyPath}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="btn"
        onClick={async () => {
          setMenuOpen(false)
          const p = await window.deployHub.dialog.openKeyFile()
          if (p) onChange({ ...draft, keyPath: p, sshKeyId: null })
        }}
      >
        Choose key…
      </button>
    </div>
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