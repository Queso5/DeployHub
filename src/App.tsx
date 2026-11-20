import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import type { AppSettings, DeployConfig, SavedProject } from '@shared/types'
import { newProject, effectiveProjectName } from '@shared/types'
import { systemPathChoice, describeSelection } from '@shared/nodeLabels'
import { ProjectDeployCard } from './components/ProjectDeployCard'
import { ProjectSettingsCard, type ProjectDraft } from './components/ProjectSettingsCard'
import { ConfigWizardModal } from './components/ConfigWizardModal'
import { ConfirmDeployModal } from './components/ConfirmDeployModal'
import { SshKeysPage } from './components/SshKeysPage'
import { Spinner } from './components/Spinner'
import { LAYOUT_DEFAULTS, loadStoredLayout, saveStoredLayout } from './layoutStorage'

type Page = 'deploy' | 'projects' | 'ssh-keys'

const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 520
const OUTPUT_MIN = 88
const OUTPUT_MAX = 520

const initialLayout = loadStoredLayout(SIDEBAR_MIN, SIDEBAR_MAX, OUTPUT_MIN, OUTPUT_MAX)

function OutputChevron({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      className={`output-toggle-chevron${collapsed ? ' is-collapsed' : ''}`}
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden
    >
      <path fill="currentColor" d="M2.25 4.5 6 8.25 9.75 4.5" />
    </svg>
  )
}

export default function App() {
  const [page, setPage] = useState<Page>('deploy')
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [drafts, setDrafts] = useState<ProjectDraft[]>([])
  const [searchDeploy, setSearchDeploy] = useState('')
  const [searchSettings, setSearchSettings] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [logText, setLogText] = useState('')
  const [outputStatus, setOutputStatus] = useState('Ready')
  const [outputExpanded, setOutputExpanded] = useState(!initialLayout.outputCollapsed)
  const [sidebarWidth, setSidebarWidth] = useState(initialLayout.sidebarWidth)
  const [outputHeight, setOutputHeight] = useState(initialLayout.outputHeight)
  const logRef = useRef<HTMLPreElement>(null)
  const outputPaneId = useId()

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

  const appendLog = useCallback((line: string) => {
    setLogText((prev) => {
      const next = prev + line + '\n'
      return next.length > 200_000 ? next.slice(-150_000) : next
    })
    setOutputStatus(busy ? 'Deploy in progress…' : 'Active')
  }, [busy])

  useEffect(() => {
    const unsub = window.deployHub.deploy.onLog((ev) => appendLog(ev.line))
    return unsub
  }, [appendLog])

  useEffect(() => {
    const el = logRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 24
    if (nearBottom) el.scrollTo(0, el.scrollHeight)
  }, [logText])

  const refreshNodeBox = useCallback(async (s: AppSettings) => {
    const installed = await window.deployHub.node.listVersions()
    const keys = [systemPathChoice, ...installed]
    const labels = keys.map((k) => (k ? k : 'System PATH (default)'))
    setNodeKeys(keys)
    setNodeLabels(labels)
    const sel = s.selectedNodeVersion?.trim() || systemPathChoice
    let idx = keys.indexOf(sel)
    if (idx < 0) idx = 0
    setNodeIndex(idx)
  }, [])

  const load = useCallback(async () => {
    const s = await window.deployHub.settings.load()
    setSettings(s)
    setDrafts(
      s.projects.map((p) => ({
        ...p,
        passphraseInput: ''
      }))
    )
  if (s.projects[0]) setSelectedId(s.projects[0].id)
    await refreshNodeBox(s)
  }, [refreshNodeBox])

  useEffect(() => {
    load()
  }, [load])

  const persist = async (next: AppSettings) => {
    await window.deployHub.settings.save(next)
    setSettings(next)
  }

  const saveDraft = async (draft: ProjectDraft, index: number) => {
    if (!settings) return
    const projects = [...settings.projects]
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

    const next: AppSettings = { ...settings, projects }
    await persist(next)

    const nextDrafts = [...drafts]
    nextDrafts[index] = { ...updated, passphraseInput: '' }
    setDrafts(nextDrafts)

    appendLog(`[${effectiveProjectName(updated)}] Project settings saved.`)
    await maybeWizard(updated)
    await load()
  }

  const maybeWizard = async (project: SavedProject) => {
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
  }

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
    setBusy(true)
    setOutputStatus('Deploy in progress…')
    const pass = await window.deployHub.safe.decrypt(project.protectedPassphrase)
    await window.deployHub.deploy.run(project, config, branch, pass)
    setBusy(false)
    setOutputStatus('Ready')
  }

  const requestDeploy = async (project: SavedProject, config: DeployConfig, branch: string) => {
    const dirty = await window.deployHub.git.dirty(project.projectPath)
    setConfirmDeploy({ project, config, branch, dirty })
  }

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
    setPage('projects')
  }

  const appStyle = {
    '--sidebar-width': `${sidebarWidth}px`,
    '--output-height': outputExpanded ? `${outputHeight}px` : 'var(--output-collapsed-height)'
  } as CSSProperties

  const toggleOutputExpanded = () => {
    setOutputExpanded((prev) => {
      const next = !prev
      saveStoredLayout({ outputCollapsed: !next })
      return next
    })
  }

  return (
    <div
      className={`app-root${layoutResizing ? ' is-resizing' : ''}`}
      style={appStyle}
    >
      <aside className="sidebar">
        <div className="title-bar">
          <img className="title-bar-icon" src="./app-icon.png" width={28} height={28} alt="" decoding="async" />
          <span>DeployHub</span>
        </div>
        <button
          type="button"
          className={`nav-btn${page === 'deploy' ? ' selected' : ''}`}
          onClick={() => setPage('deploy')}
        >
          Deploy
        </button>
        <button
          type="button"
          className={`nav-btn${page === 'projects' ? ' selected' : ''}`}
          onClick={() => setPage('projects')}
        >
          Projects
        </button>
        <button
          type="button"
          className={`nav-btn${page === 'ssh-keys' ? ' selected' : ''}`}
          onClick={() => setPage('ssh-keys')}
        >
          SSH Keys
        </button>
      </aside>

      <ManualResizeCol
        width={sidebarWidth}
        onWidth={setSidebarWidth}
        onResizing={setLayoutResizing}
        onLayoutCommit={(w) => saveStoredLayout({ sidebarWidth: w })}
      />

      <main className="main-pane">
        {settings === null ? (
          <div className="pane-loading" role="status" aria-live="polite">
            <Spinner />
            <span>Loading settings…</span>
          </div>
        ) : (
          <div key={page} className="page-view">
        {page === 'deploy' && (
          <>
            <div className="toolbar">
              <input
                className="search"
                placeholder="Search projects…"
                value={searchDeploy}
                onChange={(e) => setSearchDeploy(e.target.value)}
              />
              <select
                className="field"
                value={nodeIndex}
                onChange={(e) => onNodeChange(Number(e.target.value))}
              >
                {nodeKeys.map((key, i) => (
                  <option key={`node-${i}-${key || 'system'}`} value={i}>
                    {nodeLabels[i]}
                  </option>
                ))}
              </select>
            </div>
            <div className="cards">
              {settings.projects.map((p) => (
                <ProjectDeployCard
                  key={p.id}
                  project={p}
                  selected={p.id === selectedId}
                  busy={busy}
                  search={searchDeploy}
                  onSelect={() => setSelectedId(p.id)}
                  onDeploy={(cfg, branch) => requestDeploy(p, cfg, branch)}
                  onLogs={async (cfg) => {
                    setBusy(true)
                    const pass = await window.deployHub.safe.decrypt(p.protectedPassphrase)
                    await window.deployHub.deploy.logs(p, cfg, pass)
                    setBusy(false)
                  }}
                  onLog={appendLog}
                />
              ))}
              {!settings.projects.length && (
                <p className="empty-state">Add a project under Projects to start deploying.</p>
              )}
            </div>
          </>
        )}

        {page === 'ssh-keys' && <SshKeysPage onLog={appendLog} />}

        {page === 'projects' && (
          <>
            <div className="toolbar">
              <input
                className="search"
                placeholder="Search projects…"
                value={searchSettings}
                onChange={(e) => setSearchSettings(e.target.value)}
              />
              <button type="button" className="btn" onClick={addProject}>
                Add project
              </button>
              <button type="button" className="btn" onClick={downloadTemplate}>
                Download deploy.config template
              </button>
            </div>
            <div className="cards">
              {drafts.map((d, i) => (
                <ProjectSettingsCard
                  key={d.id}
                  draft={d}
                  search={searchSettings}
                  onChange={(next) => {
                    const copy = [...drafts]
                    copy[i] = next
                    setDrafts(copy)
                  }}
                  onSave={() => saveDraft(drafts[i], i)}
                  onRemove={async () => {
                    if (!settings) return
                    if (!confirm(`Remove "${effectiveProjectName(d)}" from DeployHub?`)) return
                    const projects = settings.projects.filter((x) => x.id !== d.id)
                    await persist({ ...settings, projects })
                    setDrafts(drafts.filter((x) => x.id !== d.id))
                    await load()
                  }}
                />
              ))}
            </div>
          </>
        )}
          </div>
        )}
      </main>

      <section id={outputPaneId} className={`output-pane${outputExpanded ? '' : ' collapsed'}`}>
        {outputExpanded && (
          <ManualResizeRow
            height={outputHeight}
            onHeight={setOutputHeight}
            onResizing={setLayoutResizing}
            onLayoutCommit={(h) => saveStoredLayout({ outputHeight: h })}
          />
        )}
        <div className="output-header">
          <button
            type="button"
            className="btn output-toggle"
            onClick={toggleOutputExpanded}
            aria-expanded={outputExpanded}
            aria-controls={outputPaneId}
          >
            <OutputChevron collapsed={!outputExpanded} />
            Output
          </button>
          <span className="row-grow output-status" role="status" aria-live="polite">
            {outputStatus}
          </span>
          <button type="button" className="btn" onClick={() => window.deployHub.deploy.stop()}>
            Stop logs
          </button>
        </div>
        {outputExpanded && (
          <pre ref={logRef} className="output-log" aria-label="Deploy output log">
            {logText}
          </pre>
        )}
      </section>

      {confirmDeploy && (
        <ConfirmDeployModal
          {...confirmDeploy}
          onCancel={() => setConfirmDeploy(null)}
          onConfirm={() => {
            const c = confirmDeploy
            setConfirmDeploy(null)
            runDeploy(c.project, c.config, c.branch)
          }}
        />
      )}

      {wizard && (
        <ConfigWizardModal
          projectName={effectiveProjectName(wizard.project)}
          folders={wizard.folders}
          suggestions={wizard.suggestions}
          onClose={() => setWizard(null)}
          onCreated={(path) => {
            if (path) {
              appendLog(`Generated deploy.config.json saved to ${path}`)
              appendLog(`Copy or move it to: ${wizard.project.projectPath}`)
            }
          }}
        />
      )}

    </div>
  )
}

function ManualResizeCol({
  width,
  onWidth,
  onResizing,
  onLayoutCommit
}: {
  width: number
  onWidth: (w: number) => void
  onResizing?: (active: boolean) => void
  onLayoutCommit?: (w: number) => void
}) {
  const clamp = (w: number) => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w))

  const resetDefault = () => {
    const w = LAYOUT_DEFAULTS.sidebarWidth
    onWidth(w)
    onLayoutCommit?.(w)
  }

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    onResizing?.(true)
    const startX = e.clientX
    const startW = width
    let lastW = startW
    const onMove = (ev: MouseEvent) => {
      lastW = clamp(startW + (ev.clientX - startX))
      onWidth(lastW)
    }
    const onUp = () => {
      onResizing?.(false)
      onLayoutCommit?.(lastW)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onWidth(clamp(width - step))
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      onWidth(clamp(width + step))
    } else if (e.key === 'Home') {
      e.preventDefault()
      onWidth(SIDEBAR_MIN)
    } else if (e.key === 'End') {
      e.preventDefault()
      onWidth(SIDEBAR_MAX)
    }
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={width}
      tabIndex={0}
      className="resize-col"
      onMouseDown={onMouseDown}
      onDoubleClick={resetDefault}
      onKeyDown={onKeyDown}
    />
  )
}

function ManualResizeRow({
  height,
  onHeight,
  onResizing,
  onLayoutCommit
}: {
  height: number
  onHeight: (h: number) => void
  onResizing?: (active: boolean) => void
  onLayoutCommit?: (h: number) => void
}) {
  const clamp = (h: number) => Math.min(OUTPUT_MAX, Math.max(OUTPUT_MIN, h))

  const resetDefault = () => {
    const h = LAYOUT_DEFAULTS.outputHeight
    onHeight(h)
    onLayoutCommit?.(h)
  }

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    onResizing?.(true)
    const startY = e.clientY
    const startH = height
    let lastH = startH
    const onMove = (ev: MouseEvent) => {
      lastH = clamp(startH + (startY - ev.clientY))
      onHeight(lastH)
    }
    const onUp = () => {
      onResizing?.(false)
      onLayoutCommit?.(lastH)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      onHeight(clamp(height + step))
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      onHeight(clamp(height - step))
    } else if (e.key === 'Home') {
      e.preventDefault()
      onHeight(OUTPUT_MIN)
    } else if (e.key === 'End') {
      e.preventDefault()
      onHeight(OUTPUT_MAX)
    }
  }

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize output panel"
      aria-valuemin={OUTPUT_MIN}
      aria-valuemax={OUTPUT_MAX}
      aria-valuenow={height}
      tabIndex={0}
      className="output-grip"
      onMouseDown={onMouseDown}
      onDoubleClick={resetDefault}
      onKeyDown={onKeyDown}
    />
  )
}