import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { AppSettings, DeployConfig, SavedProject } from '@shared/types'
import { newProject, effectiveProjectName } from '@shared/types'
import { systemPathChoice, describeSelection } from '@shared/nodeLabels'
import { ProjectDeployCard } from './components/ProjectDeployCard'
import { DetailEmpty, DetailPane, ListPane, ListRow, SplitView } from './components/SplitView'
import { LIST_PANE_MAX, LIST_PANE_MIN } from './components/ManualResizeCol'
import { ProjectSettingsDetail, projectListTitle, type ProjectDraft } from './components/ProjectSettingsCard'
import { ConfigWizardModal } from './components/ConfigWizardModal'
import { ConfirmDeployModal } from './components/ConfirmDeployModal'
import { SshKeysPage } from './components/SshKeysPage'
import { DeployHistoryPage } from './components/DeployHistoryPage'
import { Icon } from './components/Icon'
import { Spinner } from './components/Spinner'
import { OutputPane } from './components/OutputPane'
import { logStore } from './logStore'
import { clearBranchCache } from './branchCache'
import { loadStoredLayout, saveStoredLayout } from './layoutStorage'
import { EXIT_DUR_FAST_MS, useDelayedUnmount } from './useDelayedUnmount'

type Page = 'deploy' | 'projects' | 'history' | 'ssh-keys'

const OUTPUT_MIN = 88
const OUTPUT_MAX = 520

const initialLayout = loadStoredLayout(LIST_PANE_MIN, LIST_PANE_MAX, OUTPUT_MIN, OUTPUT_MAX)

export default function App() {
  const [page, setPage] = useState<Page>('deploy')
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [drafts, setDrafts] = useState<ProjectDraft[]>([])
  const [searchDeploy, setSearchDeploy] = useState('')
  const [searchSettings, setSearchSettings] = useState('')
  const [searchHistory, setSearchHistory] = useState('')
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [deployBusy, setDeployBusy] = useState(false)
  const [deployingProjectId, setDeployingProjectId] = useState<string | null>(null)
  const [loggingProjectId, setLoggingProjectId] = useState<string | null>(null)
  const deployBusyRef = useRef(deployBusy)
  const [logsBusy, setLogsBusy] = useState(false)
  const logsBusyRef = useRef(logsBusy)
  const [outputStatus, setOutputStatus] = useState('Ready')
  const [outputExpanded, setOutputExpanded] = useState(!initialLayout.outputCollapsed)
  const [outputHeight, setOutputHeight] = useState(initialLayout.outputHeight)
  const [listWidth, setListWidth] = useState(initialLayout.sidebarWidth)
  const outputPaneId = useId()
  const appRootRef = useRef<HTMLDivElement>(null)

  const [confirmDeploy, setConfirmDeploy] = useState<{
    project: SavedProject
    config: DeployConfig
    branch: string
    dirty: boolean
  } | null>(null)

  const [wizard, setWizard] = useState<{
    project: SavedProject
    folders: string[]
    suggestions: Record<string, boolean>
  } | null>(null)

  const [nodeLabels, setNodeLabels] = useState<string[]>(['System PATH (default)'])
  const [nodeKeys, setNodeKeys] = useState<string[]>([systemPathChoice])
  const [nodeIndex, setNodeIndex] = useState(0)
  const [layoutResizing, setLayoutResizing] = useState(false)

  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const deployCardProjectRef = useRef<SavedProject | null>(null)

  useEffect(() => {
    deployBusyRef.current = deployBusy
  }, [deployBusy])

  useEffect(() => {
    logsBusyRef.current = logsBusy
  }, [logsBusy])

  const prevDeployProjectRef = useRef<string | null>(null)
  useEffect(() => {
    if (page !== 'deploy' || selectedId == null) return
    if (deployBusy || logsBusy) return
    if (prevDeployProjectRef.current === selectedId) return
    prevDeployProjectRef.current = selectedId
    logStore.clear()
    setOutputStatus('Ready')
  }, [page, selectedId, deployBusy, logsBusy])

  const appendLog = useCallback((line: string) => {
    logStore.append(line)
    if (line.includes('— logs stopped —')) {
      logsBusyRef.current = false
      setLogsBusy(false)
      setLoggingProjectId(null)
      setOutputStatus('Ready')
      return
    }
    if (deployBusyRef.current) setOutputStatus('Deploy in progress…')
  }, [])

  useEffect(() => {
    const unsub = window.deployHub.deploy.onLog((ev) => appendLog(ev.line))
    return unsub
  }, [appendLog])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') logStore.flushNow()
    }
    const onPageHide = () => logStore.flushNow()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [])

  const load = useCallback(async () => {
    const [s, installed] = await Promise.all([
      window.deployHub.settings.load(),
      window.deployHub.node.listVersions()
    ])
    setSettings(s)
    setDrafts(
      s.projects.map((p) => ({
        ...p,
        passphraseInput: ''
      }))
    )
    setSelectedId((prev) => {
      if (prev && s.projects.some((p) => p.id === prev)) return prev
      return s.projects[0]?.id ?? null
    })
    const keys = [systemPathChoice, ...installed]
    const labels = keys.map((k) => (k ? k : 'System PATH (default)'))
    setNodeKeys(keys)
    setNodeLabels(labels)
    const sel = s.selectedNodeVersion?.trim() || systemPathChoice
    let idx = keys.indexOf(sel)
    if (idx < 0) idx = 0
    setNodeIndex(idx)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const persist = async (next: AppSettings) => {
    await window.deployHub.settings.save(next)
    setSettings(next)
  }

  const selectListId = useCallback((id: string) => {
    setSelectedId((prev) => {
      if (
        prev !== id &&
        page === 'deploy' &&
        !deployBusyRef.current &&
        !logsBusyRef.current
      ) {
        logStore.clear()
        setOutputStatus('Ready')
        prevDeployProjectRef.current = id
      }
      return id
    })
  }, [page])

  const commitSidebarWidth = useCallback((w: number) => saveStoredLayout({ sidebarWidth: w }), [])

  const changeDraft = useCallback((next: ProjectDraft) => {
    setDrafts((prev) => {
      const index = prev.findIndex((d) => d.id === next.id)
      if (index < 0) return prev
      const copy = [...prev]
      copy[index] = next
      return copy
    })
  }, [])

  const maybeWizard = useCallback(async (project: SavedProject) => {
    const dir = project.projectPath.trim()
    if (!dir) return
    const st = await window.deployHub.deploy.configStatus(dir)
    if (st.ok) {
      appendLog(`[${effectiveProjectName(project)}] deploy.config.json OK — ${st.summary}`)
      return
    }
    appendLog(`[${effectiveProjectName(project)}] No deploy.config.json — analyzing subfolders…`)
    const { folders, suggestions } = await window.deployHub.config.analyzeFolders(dir)
    if (!folders.length) {
      appendLog(`[${effectiveProjectName(project)}] No subfolders found. Download deploy.config template and edit manually.`)
      return
    }
    for (const f of folders) {
      const role = suggestions[f] ? 'Frontend (suggested)' : 'Backend (suggested)'
      appendLog(`  • ${f} — ${role}`)
    }
    setWizard({ project, folders, suggestions })
  }, [appendLog])

  const saveDraft = useCallback(async (draft: ProjectDraft, index: number) => {
    const s = settingsRef.current
    if (!s) return
    const projects = [...s.projects]
    const prev = projects[index]
    const updated: SavedProject = {
      id: draft.id,
      displayName: draft.displayName.trim(),
      projectPath: draft.projectPath.trim(),
      keyPath: draft.keyPath.trim(),
      sshKeyId: draft.sshKeyId ?? null,
      defaultUser: draft.defaultUser.trim(),
      protectedPassphrase: draft.passphraseInput ? draft.passphraseInput : '***'
    }
    if (index >= 0 && index < projects.length) projects[index] = updated
    else projects.push(updated)

    const next: AppSettings = { ...s, projects }
    await persist(next)

    setDrafts((prev) => {
      const nextDrafts = [...prev]
      nextDrafts[index] = { ...updated, passphraseInput: '' }
      return nextDrafts
    })

    appendLog(`[${effectiveProjectName(updated)}] Project settings saved.`)
    await maybeWizard(updated)
    await load()
  }, [appendLog, load, maybeWizard])

  const onNodeChange = async (index: number) => {
    if (!settings) return
    setNodeIndex(index)
    const ver = nodeKeys[index]
    const next: AppSettings = {
      ...settings,
      selectedNodeVersion: ver || null
    }
    await persist(next)
    appendLog(`Node.js for frontend builds: ${describeSelection(next.selectedNodeVersion)}`)
  }

  const runDeploy = async (project: SavedProject, config: DeployConfig, branch: string) => {
    deployBusyRef.current = true
    setDeployBusy(true)
    setDeployingProjectId(project.id)
    setOutputStatus('Deploy in progress…')
    try {
      const pass = await window.deployHub.safe.decrypt(project.protectedPassphrase)
      const result = await window.deployHub.deploy.run(project, config, branch, pass)
      setHistoryRefreshKey((k) => k + 1)
      if (result?.ok) {
        clearBranchCache(project.projectPath)
        const logName = effectiveProjectName(project)
        logsBusyRef.current = true
        setLogsBusy(true)
        setLoggingProjectId(project.id)
        setOutputStatus(`Live logs · ${logName}`)
      }
    } finally {
      logStore.flushNow()
      deployBusyRef.current = false
      setDeployBusy(false)
      setDeployingProjectId(null)
      if (!logsBusyRef.current) setOutputStatus('Ready')
    }
  }

  const requestDeploy = async (project: SavedProject, config: DeployConfig, branch: string) => {
    const dirty = await window.deployHub.git.dirty(project.projectPath)
    setConfirmDeploy({ project, config, branch, dirty })
  }

  const requestDeployRef = useRef(requestDeploy)
  requestDeployRef.current = requestDeploy

  const runDeployRef = useRef(runDeploy)
  runDeployRef.current = runDeploy

  const wizardRef = useRef(wizard)
  wizardRef.current = wizard

  const confirmDeployOpen = confirmDeploy !== null
  const { mounted: confirmMounted, closing: confirmClosing } = useDelayedUnmount(confirmDeployOpen, EXIT_DUR_FAST_MS)
  const confirmDeployPayloadRef = useRef(confirmDeploy)
  if (confirmDeploy) confirmDeployPayloadRef.current = confirmDeploy

  const wizardOpen = wizard !== null
  const { mounted: wizardMounted, closing: wizardClosing } = useDelayedUnmount(wizardOpen, EXIT_DUR_FAST_MS)
  const wizardPayloadRef = useRef(wizard)
  if (wizard) wizardPayloadRef.current = wizard

  const downloadTemplate = async () => {
    try {
      const json = await window.deployHub.config.template()
      const path = await window.deployHub.dialog.saveJson('deploy.config.example.json', json)
      if (path) appendLog(`Saved deploy.config template to ${path}`)
    } catch (ex) {
      appendLog('✖ ' + (ex as Error).message)
    }
  }

  const addProject = async () => {
    if (!settings) return
    const p = newProject()
    const next = { ...settings, projects: [...settings.projects, p] }
    await persist(next)
    setDrafts([...drafts, { ...p, passphraseInput: '' }])
    setSelectedId(p.id)
    setPage('projects')
  }

  const saveSelectedDraft = useCallback(() => {
    if (!selectedId) return
    setDrafts((prev) => {
      const index = prev.findIndex((d) => d.id === selectedId)
      if (index < 0) return prev
      void saveDraft(prev[index], index)
      return prev
    })
  }, [selectedId, saveDraft])

  const removeDraft = async (d: ProjectDraft) => {
    if (!settings) return
    if (!confirm(`Remove "${effectiveProjectName(d)}" from DeployHub?`)) return
    const projects = settings.projects.filter((x) => x.id !== d.id)
    await persist({ ...settings, projects })
    const nextDrafts = drafts.filter((x) => x.id !== d.id)
    setDrafts(nextDrafts)
    setSelectedId(nextDrafts[0]?.id ?? null)
  }

  const filteredDeployProjects = useMemo(() => {
    if (!settings) return []
    const query = searchDeploy.trim().toLowerCase()
    return settings.projects.filter((p) => {
      const name = effectiveProjectName(p)
      const hay = `${name} ${p.projectPath}`.toLowerCase()
      return !query || hay.includes(query)
    })
  }, [settings, searchDeploy])

  const deployListOptionIds = useMemo(
    () => filteredDeployProjects.map((p) => p.id),
    [filteredDeployProjects]
  )

  const selectedDeployProject = useMemo(() => {
    if (!settings || selectedId == null) return null
    return settings.projects.find((p) => p.id === selectedId) ?? null
  }, [settings, selectedId])

  deployCardProjectRef.current = page === 'deploy' ? selectedDeployProject : null

  const filteredSettingsDrafts = useMemo(() => {
    const query = searchSettings.trim().toLowerCase()
    return drafts.filter((d) => {
      const hay = `${projectListTitle(d)} ${d.projectPath}`.toLowerCase()
      return !query || hay.includes(query)
    })
  }, [drafts, searchSettings])

  const settingsListOptionIds = useMemo(
    () => filteredSettingsDrafts.map((d) => d.id),
    [filteredSettingsDrafts]
  )

  const selectedSettingsDraft = useMemo(() => {
    if (selectedId == null) return null
    return drafts.find((d) => d.id === selectedId) ?? null
  }, [drafts, selectedId])

  const liveLogsProjectName = useMemo(() => {
    if (!settings || loggingProjectId == null) return null
    const project = settings.projects.find((p) => p.id === loggingProjectId)
    return project ? effectiveProjectName(project) : null
  }, [settings, loggingProjectId])

  const onDeployCardRequest = useCallback((config: DeployConfig, branch: string) => {
    const project = deployCardProjectRef.current
    if (project) void requestDeployRef.current(project, config, branch)
  }, [])

  const onDeployCardLogs = useCallback(async (config: DeployConfig) => {
    const project = deployCardProjectRef.current
    if (!project) return
    const wasAlreadyStreaming = logsBusyRef.current
    const name = effectiveProjectName(project)
    if (!wasAlreadyStreaming) {
      logsBusyRef.current = true
      setLogsBusy(true)
      setLoggingProjectId(project.id)
      setOutputStatus(`Live logs · ${name}`)
    }
    try {
      const pass = await window.deployHub.safe.decrypt(project.protectedPassphrase)
      const result = await window.deployHub.deploy.logs(project, config, pass)
      if (result && !result.ok && result.error) {
        appendLog(`✖ ${result.error}`)
        if (!wasAlreadyStreaming) {
          logsBusyRef.current = false
          setLogsBusy(false)
          setLoggingProjectId(null)
          setOutputStatus(deployBusyRef.current ? 'Deploy in progress…' : 'Ready')
        }
      }
    } finally {
      if (!wasAlreadyStreaming && logsBusyRef.current) {
        logsBusyRef.current = false
        setLogsBusy(false)
        setLoggingProjectId(null)
        setOutputStatus(deployBusyRef.current ? 'Deploy in progress…' : 'Ready')
      }
    }
  }, [appendLog])

  const handleRemoveSelectedDraft = useCallback(() => {
    if (selectedSettingsDraft) void removeDraft(selectedSettingsDraft)
  }, [selectedSettingsDraft])

  const appStyle = useMemo(
    () =>
      ({
        '--output-height': outputExpanded ? `${outputHeight}px` : 'var(--output-collapsed-height)'
      }) as CSSProperties,
    [outputExpanded, outputHeight]
  )

  const toggleOutputExpanded = useCallback(() => {
    setOutputExpanded((prev) => {
      const next = !prev
      saveStoredLayout({ outputCollapsed: !next })
      return next
    })
  }, [])

  const closeConfirmDeploy = useCallback(() => setConfirmDeploy(null), [])

  const confirmDeployRun = useCallback(() => {
    setConfirmDeploy((c) => {
      if (c) void runDeployRef.current(c.project, c.config, c.branch)
      return null
    })
  }, [])

  const closeWizard = useCallback(() => setWizard(null), [])

  const onWizardCreated = useCallback(
    (path: string | null) => {
      if (!path) return
      appendLog(`Generated deploy.config.json saved to ${path}`)
      const dest = wizardRef.current?.project.projectPath
      if (dest) appendLog(`Copy or move it to: ${dest}`)
    },
    [appendLog]
  )

  const deployListRows = useMemo(
    () =>
      filteredDeployProjects.map((p) => (
        <ListRow
          key={p.id}
          id={p.id}
          selected={p.id === selectedId}
          streaming={p.id === deployingProjectId || p.id === loggingProjectId}
          title={effectiveProjectName(p)}
          subtitle={p.projectPath || 'No folder selected'}
          onSelectId={selectListId}
        />
      )),
    [filteredDeployProjects, selectedId, deployingProjectId, loggingProjectId, selectListId]
  )

  const settingsListRows = useMemo(
    () =>
      filteredSettingsDrafts.map((d) => (
        <ListRow
          key={d.id}
          id={d.id}
          selected={d.id === selectedId}
          title={projectListTitle(d)}
          subtitle={d.projectPath || 'No folder selected'}
          onSelectId={selectListId}
        />
      )),
    [filteredSettingsDrafts, selectedId, selectListId]
  )

  return (
    <div
      ref={appRootRef}
      className={`app-root${layoutResizing ? ' is-resizing' : ''}`}
      style={appStyle}
    >
      <header className="toolbar">
        <div className="toolbar-start">
          <div className="app-brand" data-tooltip="DeployHub" data-tooltip-pos="bottom">
            <img className="app-brand-icon" src="./app-icon.png" width={16} height={16} alt="" decoding="async" />
          </div>
          <nav className="nav-tabs" aria-label="Pages">
            <button
              type="button"
              className="nav-tab"
              aria-current={page === 'deploy' ? 'page' : undefined}
              onClick={() => setPage('deploy')}
            >
              <Icon name="rocket" />
              Deploy
            </button>
            <button
              type="button"
              className="nav-tab"
              aria-current={page === 'projects' ? 'page' : undefined}
              onClick={() => setPage('projects')}
            >
              <Icon name="repo" />
              Projects
            </button>
            <button
              type="button"
              className="nav-tab"
              aria-current={page === 'history' ? 'page' : undefined}
              onClick={() => setPage('history')}
            >
              <Icon name="clock" />
              History
            </button>
            <button
              type="button"
              className="nav-tab"
              aria-current={page === 'ssh-keys' ? 'page' : undefined}
              onClick={() => setPage('ssh-keys')}
            >
              <Icon name="key" />
              SSH Keys
            </button>
          </nav>
        </div>
        {page === 'deploy' && settings && (
          <div className="toolbar-end">
            <label className="toolbar-node">
              <span className="toolbar-node-label">Node</span>
              <select
                className="field"
                value={nodeIndex}
                aria-label="Node.js version for frontend builds"
                onChange={(e) => onNodeChange(Number(e.target.value))}
              >
                {nodeKeys.map((key, i) => (
                  <option key={`node-${i}-${key || 'system'}`} value={i}>
                    {nodeLabels[i]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </header>

      <main className="main-pane">
        {settings === null ? (
          <div className="pane-loading" role="status" aria-live="polite">
            <Spinner />
            <span>Loading settings…</span>
          </div>
        ) : (
          <div key={page} className="page-view">
        {page === 'deploy' && settings && (
            <SplitView
              listWidth={listWidth}
              onListWidthChange={setListWidth}
              onResizing={setLayoutResizing}
              onListWidthCommit={commitSidebarWidth}
              list={
                <ListPane
                  ariaLabel="Projects"
                  selectedId={selectedId}
                  optionIds={deployListOptionIds}
                  onSelect={selectListId}
                  header={
                    <input
                      className="search"
                      placeholder="Search projects…"
                      value={searchDeploy}
                      onChange={(e) => setSearchDeploy(e.target.value)}
                    />
                  }
                >
                  {!settings.projects.length && (
                    <div className="empty-state">
                      <Icon name="server" size={32} className="empty-state-icon" />
                      <p>Add a project under Projects to start deploying.</p>
                    </div>
                  )}
                  {deployListRows}
                </ListPane>
              }
              detail={
                <DetailPane>
                  {selectedDeployProject ? (
                    <ProjectDeployCard
                      key={selectedDeployProject.id}
                      project={selectedDeployProject}
                      deployBusy={deployBusy}
                      logsBusy={logsBusy}
                      onDeploy={onDeployCardRequest}
                      onLogs={onDeployCardLogs}
                      onLog={appendLog}
                    />
                  ) : (
                    <DetailEmpty>
                      <Icon name="rocket" size={32} className="empty-state-icon" />
                      <p>Select a project to deploy.</p>
                    </DetailEmpty>
                  )}
                </DetailPane>
              }
            />
        )}

        {page === 'ssh-keys' && (
          <SshKeysPage
            onLog={appendLog}
            listWidth={listWidth}
            onListWidthChange={setListWidth}
            onResizing={setLayoutResizing}
            onListWidthCommit={commitSidebarWidth}
          />
        )}

        {page === 'history' && settings && (
          <DeployHistoryPage
            projects={settings.projects}
            selectedId={selectedId}
            search={searchHistory}
            onSearchChange={setSearchHistory}
            onSelectId={selectListId}
            listWidth={listWidth}
            onListWidthChange={setListWidth}
            onResizing={setLayoutResizing}
            onListWidthCommit={commitSidebarWidth}
            refreshKey={historyRefreshKey}
          />
        )}

        {page === 'projects' && (
            <SplitView
              listWidth={listWidth}
              onListWidthChange={setListWidth}
              onResizing={setLayoutResizing}
              onListWidthCommit={commitSidebarWidth}
              list={
                <ListPane
                  ariaLabel="Project settings"
                  selectedId={selectedId}
                  optionIds={settingsListOptionIds}
                  onSelect={selectListId}
                  header={
                    <div className="list-pane-header-row">
                      <input
                        className="search"
                        placeholder="Search projects…"
                        value={searchSettings}
                        onChange={(e) => setSearchSettings(e.target.value)}
                      />
                      <button type="button" className="btn btn-primary btn-compact" onClick={addProject}>
                        <Icon name="plus" />
                        <span>Add project</span>
                      </button>
                    </div>
                  }
                  footer={
                    <button type="button" className="btn btn-subtle btn-block" onClick={downloadTemplate}>
                      Download deploy.config template
                    </button>
                  }
                >
                  {!drafts.length && (
                    <div className="empty-state">
                      <Icon name="repo" size={32} className="empty-state-icon" />
                      <p>Add a project to configure deploy settings.</p>
                    </div>
                  )}
                  {settingsListRows}
                </ListPane>
              }
              detail={
                <DetailPane>
                  {selectedSettingsDraft ? (
                    <ProjectSettingsDetail
                      key={selectedSettingsDraft.id}
                      draft={selectedSettingsDraft}
                      onChange={changeDraft}
                      onSave={saveSelectedDraft}
                      onRemove={handleRemoveSelectedDraft}
                    />
                  ) : !drafts.length ? (
                    <DetailEmpty>
                      <Icon name="repo" size={32} className="empty-state-icon" />
                      <button type="button" className="btn btn-primary" onClick={addProject}>
                        <Icon name="plus" />
                        Add project
                      </button>
                    </DetailEmpty>
                  ) : (
                    <DetailEmpty>
                      <Icon name="repo" size={32} className="empty-state-icon" />
                      <p>Select a project to edit settings.</p>
                    </DetailEmpty>
                  )}
                </DetailPane>
              }
            />
        )}
          </div>
        )}
      </main>

      <OutputPane
        sectionId={outputPaneId}
        layoutTargetRef={appRootRef}
        outputExpanded={outputExpanded}
        outputHeight={outputHeight}
        outputStatus={outputStatus}
        liveLogsProjectName={liveLogsProjectName}
        onToggleExpanded={toggleOutputExpanded}
        onHeightChange={setOutputHeight}
        onResizing={setLayoutResizing}
      />

      {confirmMounted && confirmDeployPayloadRef.current && (
        <ConfirmDeployModal
          {...confirmDeployPayloadRef.current}
          closing={confirmClosing}
          onCancel={closeConfirmDeploy}
          onConfirm={confirmDeployRun}
        />
      )}

      {wizardMounted && wizardPayloadRef.current && (
        <ConfigWizardModal
          projectName={effectiveProjectName(wizardPayloadRef.current.project)}
          folders={wizardPayloadRef.current.folders}
          suggestions={wizardPayloadRef.current.suggestions}
          closing={wizardClosing}
          onClose={closeWizard}
          onCreated={onWizardCreated}
        />
      )}

    </div>
  )
}