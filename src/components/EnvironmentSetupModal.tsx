import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { ProjectEnvironment, SavedProject } from '@shared/types'
import {
  configRelPathForNewEnvironment,
  displayNameFromConfigFile,
  isDeployConfigCandidate
} from '@shared/projectEnvironments'
import { Modal, ModalActions } from './Modal'

export type EnvironmentSetupResult = {
  flow: 'create' | 'import'
  name: string
  configRelPath: string
  defaultUser: string
  openWizard: boolean
  copyFromRelPath?: string
  /** When set, copy this file into the project at `configRelPath` on save. */
  importSourceFilePath?: string
}

type Props = {
  project: SavedProject
  existingRelPaths: string[]
  existingEnvNames: string[]
  mode: 'first' | 'add'
  /** When creating, copy from this env config (add mode only). */
  copyFromRelPath?: string
  /** Folder wizard already ran; Create will write generated deploy targets. */
  hasPendingFolderConfig?: boolean
  closing?: boolean
  onClose: () => void
  onComplete: (result: EnvironmentSetupResult) => void
}

type Flow = 'create' | 'import'

export function EnvironmentSetupModal({
  project,
  existingRelPaths,
  existingEnvNames,
  mode,
  copyFromRelPath,
  hasPendingFolderConfig = false,
  closing,
  onClose,
  onComplete
}: Props) {
  const draftEnvId = useMemo(() => crypto.randomUUID().replace(/-/g, ''), [])
  const [flow, setFlow] = useState<Flow>(mode === 'first' ? 'create' : 'create')
  const [name, setName] = useState('')
  const [defaultUser, setDefaultUser] = useState('')
  const [importRelPath, setImportRelPath] = useState('')
  const [importExternalPath, setImportExternalPath] = useState('')
  const [candidates, setCandidates] = useState<{ relPath: string; suggestedName: string }[]>([])
  const [importSummary, setImportSummary] = useState('')
  const [importError, setImportError] = useState('')
  const [loadingCandidates, setLoadingCandidates] = useState(false)
  const [error, setError] = useState('')

  const idName = useId()
  const idUser = useId()
  const projectPath = project.projectPath.trim()

  const createRelPath = useMemo(
    () => configRelPathForNewEnvironment(name || 'env', draftEnvId, existingRelPaths),
    [name, draftEnvId, existingRelPaths]
  )

  const loadCandidates = useCallback(async () => {
    if (!projectPath) {
      setCandidates([])
      return
    }
    setLoadingCandidates(true)
    try {
      const list = await window.deployHub.env.listConfigCandidates(projectPath, existingRelPaths)
      setCandidates(list)
      if (!list.length) return
      const pickFirst = () => {
        setImportRelPath(list[0]!.relPath)
        setName(list[0]!.suggestedName)
      }
      if (
        mode === 'first' &&
        !hasPendingFolderConfig &&
        !importRelPath &&
        !importExternalPath
      ) {
        setFlow('import')
        pickFirst()
      } else if (flow === 'import' && !importRelPath && !importExternalPath) {
        pickFirst()
      }
    } finally {
      setLoadingCandidates(false)
    }
  }, [projectPath, existingRelPaths, importRelPath, importExternalPath, mode, flow, hasPendingFolderConfig])

  useEffect(() => {
    void loadCandidates()
  }, [loadCandidates])

  useEffect(() => {
    if (hasPendingFolderConfig) setFlow('create')
  }, [hasPendingFolderConfig])

  useEffect(() => {
    if (flow !== 'import') {
      setImportSummary('')
      setImportError('')
      return
    }
    if (!importExternalPath && (!projectPath || !importRelPath)) {
      setImportSummary('')
      setImportError('')
      return
    }
    let cancelled = false
    const load = async () => {
      const st = importExternalPath
        ? await window.deployHub.deploy.configFromFile(importExternalPath)
        : await window.deployHub.deploy.configStatus(projectPath, importRelPath)
      if (cancelled) return
      if (!st.ok) {
        setImportError(st.error ?? 'Invalid config')
        setImportSummary('')
      } else {
        setImportError('')
        setImportSummary(st.summary ?? 'OK')
        if (st.config?.user?.trim()) setDefaultUser(st.config.user.trim())
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [flow, projectPath, importRelPath, importExternalPath])

  useEffect(() => {
    if (flow !== 'import') return
    if (importExternalPath) {
      const base = importExternalPath.split(/[/\\]/).pop() ?? importExternalPath
      setName(displayNameFromConfigFile(base))
      return
    }
    if (!importRelPath) return
    const match = candidates.find((c) => c.relPath === importRelPath)
    if (match) setName(match.suggestedName)
  }, [importRelPath, importExternalPath, candidates, flow])

  const nameTaken = useMemo(() => {
    const n = name.trim().toLowerCase()
    return n.length > 0 && existingEnvNames.some((e) => e.trim().toLowerCase() === n)
  }, [name, existingEnvNames])

  const submit = () => {
    setError('')
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Enter an environment name.')
      return
    }
    if (nameTaken) {
      setError('An environment with this name already exists.')
      return
    }
    if (!projectPath) {
      setError('Set the project folder in Settings before adding an environment.')
      return
    }

    if (flow === 'create') {
      const rel = createRelPath
      if (existingRelPaths.includes(rel)) {
        setError('That config file is already used by another environment.')
        return
      }
      onComplete({
        flow: 'create',
        name: trimmedName,
        configRelPath: rel,
        defaultUser: defaultUser.trim(),
        openWizard: true,
        copyFromRelPath: copyFromRelPath?.trim() || undefined
      })
      return
    }

    if (!importRelPath && !importExternalPath) {
      setError('Select a config file to import.')
      return
    }
    if (importError) {
      setError(importError)
      return
    }

    if (importExternalPath) {
      const base = importExternalPath.split(/[/\\]/).pop() ?? ''
      let destRel = isDeployConfigCandidate(base)
        ? base
        : configRelPathForNewEnvironment(trimmedName, draftEnvId, existingRelPaths)
      if (existingRelPaths.includes(destRel)) {
        destRel = configRelPathForNewEnvironment(trimmedName, draftEnvId, existingRelPaths)
      }
      onComplete({
        flow: 'import',
        name: trimmedName,
        configRelPath: destRel,
        defaultUser: defaultUser.trim(),
        openWizard: false,
        importSourceFilePath: importExternalPath
      })
      return
    }

    if (existingRelPaths.includes(importRelPath)) {
      setError('That config file is already linked to another environment.')
      return
    }
    onComplete({
      flow: 'import',
      name: trimmedName,
      configRelPath: importRelPath,
      defaultUser: defaultUser.trim(),
      openWizard: false
    })
  }

  const browseImport = async () => {
    setError('')
    try {
      if (!window.deployHub.dialog.pickDeployConfig) {
        setError('This build is missing the file picker. Rebuild or run npm run dev from the latest source.')
        return
      }
      const picked = await window.deployHub.dialog.pickDeployConfig(projectPath || undefined)
      if (!picked) return
      if ('error' in picked) {
        setError(picked.error)
        return
      }
      setImportExternalPath('')
      setImportRelPath('')
      if (picked.relPath) {
        setImportRelPath(picked.relPath)
        setCandidates((prev) => {
          if (prev.some((c) => c.relPath === picked.relPath)) return prev
          const base = picked.relPath!.split('/').pop() ?? picked.relPath!
          return [...prev, { relPath: picked.relPath!, suggestedName: displayNameFromConfigFile(base) }]
        })
      } else {
        setImportExternalPath(picked.absolutePath)
      }
    } catch (ex) {
      setError((ex as Error).message || 'Could not open the file picker.')
    }
  }

  const importDestHint = useMemo(() => {
    if (!importExternalPath || !name.trim()) return ''
    const base = importExternalPath.split(/[/\\]/).pop() ?? ''
    if (isDeployConfigCandidate(base) && !existingRelPaths.includes(base)) return base
    return configRelPathForNewEnvironment(name.trim(), draftEnvId, existingRelPaths)
  }, [importExternalPath, name, draftEnvId, existingRelPaths])

  const title = mode === 'first' ? 'Set up first environment' : 'Add environment'

  return (
    <Modal title={title} onClose={onClose} closing={closing}>
      {!projectPath && (
        <p className="callout callout-danger callout-inline" role="alert">
          Choose a project folder in Settings before adding an environment.
        </p>
      )}

      <div className="env-setup-flow-toggle" role="tablist" aria-label="Setup mode">
        <button
          type="button"
          role="tab"
          aria-selected={flow === 'create'}
          className={`env-setup-flow-btn${flow === 'create' ? ' env-setup-flow-btn-active' : ''}`}
          onClick={() => setFlow('create')}
        >
          Create new
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={flow === 'import'}
          className={`env-setup-flow-btn${flow === 'import' ? ' env-setup-flow-btn-active' : ''}`}
          onClick={() => setFlow('import')}
        >
          Import existing
        </button>
      </div>

      {flow === 'create' ? (
        <div className="stack env-setup-panel">
          {hasPendingFolderConfig ? (
            <p className="field-hint">
              Deploy folders are ready. Continue writes <span className="env-config-path-hint">{createRelPath}</span>{' '}
              in the project folder.
            </p>
          ) : (
            <p className="field-hint">
              Generates <span className="env-config-path-hint">{createRelPath}</span> when you continue (or pick folders
              after if you skipped the folder step).
            </p>
          )}
          <label htmlFor={idName}>
            Environment name
            <input
              id={idName}
              value={name}
              placeholder="e.g. UAT"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <p className="field-hint">
            Config file: <span className="env-config-path-hint">{createRelPath}</span>
          </p>
          {copyFromRelPath && (
            <p className="field-hint">Starts from a copy of <code>{copyFromRelPath}</code> when you continue.</p>
          )}
          <label htmlFor={idUser}>
            SSH user (optional)
            <input
              id={idUser}
              value={defaultUser}
              placeholder="e.g. deploy"
              onChange={(e) => setDefaultUser(e.target.value)}
            />
          </label>
        </div>
      ) : (
        <div className="stack env-setup-panel">
          {loadingCandidates ? (
            <p className="field-hint">Scanning project folder…</p>
          ) : (
            <>
              <p className="field-hint">
                Link an existing <code>*-deploy.config.json</code> in the project, or Browse for one elsewhere instead of
                generating from folder picks.
              </p>
              {candidates.length > 0 ? (
                <div className="deploy-env-choose-list" role="radiogroup" aria-label="Config files">
                  {candidates.map((c) => (
                    <label
                      key={c.relPath}
                      className={`deploy-env-choose-row${
                        importRelPath === c.relPath ? ' deploy-env-choose-row-selected' : ''
                      }`}
                    >
                      <input
                        type="radio"
                        className="deploy-env-choose-radio"
                        name="import-config"
                        checked={!importExternalPath && importRelPath === c.relPath}
                        onChange={() => {
                          setImportExternalPath('')
                          setImportRelPath(c.relPath)
                        }}
                      />
                      <span className="deploy-env-choose-row-text">
                        <span className="deploy-env-choose-name">{c.suggestedName}</span>
                        <span className="deploy-env-choose-config">{c.relPath}</span>
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="field-hint">
                  No deploy config in the project root yet. Browse for <code>deploy.config.json</code> or{' '}
                  <code>*-deploy.config.json</code> anywhere on disk.
                </p>
              )}
              <button type="button" className="btn btn-subtle" onClick={() => void browseImport()}>
                Browse…
              </button>
              {importExternalPath && (
                <p className="field-hint env-config-path-hint" title={importExternalPath}>
                  Selected: {importExternalPath}
                  {importDestHint && projectPath
                    ? ` — will be copied to ${importDestHint} in the project folder.`
                    : importDestHint
                      ? ` — will be saved as ${importDestHint} in the project folder.`
                      : ''}
                </p>
              )}
            </>
          )}
          {importSummary && <p className="field-hint">{importSummary}</p>}
          {importError && !error && (
            <p className="callout callout-danger callout-inline" role="alert">
              {importError}
            </p>
          )}
          <label htmlFor={idName}>
            Environment name
            <input
              id={idName}
              value={name}
              placeholder="Filled from the file you pick"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label htmlFor={idUser}>
            SSH user (optional)
            <input
              id={idUser}
              value={defaultUser}
              placeholder="e.g. deploy"
              onChange={(e) => setDefaultUser(e.target.value)}
            />
          </label>
        </div>
      )}

      {error && (
        <p className="callout callout-danger callout-inline" role="alert">
          {error}
        </p>
      )}

      <ModalActions>
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={!projectPath} onClick={submit}>
          Continue
        </button>
      </ModalActions>
    </Modal>
  )
}