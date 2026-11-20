import { useEffect, useState } from 'react'
import type { DeployConfig, SavedProject } from '@shared/types'
import { effectiveProjectName } from '@shared/types'
import { Spinner } from './Spinner'

function SyncIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </svg>
  )
}

type Props = {
  project: SavedProject
  selected: boolean
  busy: boolean
  search: string
  onSelect: () => void
  onDeploy: (config: DeployConfig, branch: string) => void
  onLogs: (config: DeployConfig) => void
  onLog: (line: string) => void
}

export function ProjectDeployCard({
  project,
  selected,
  busy,
  search,
  onSelect,
  onDeploy,
  onLogs,
  onLog
}: Props) {
  const [summary, setSummary] = useState('')
  const [summaryIsError, setSummaryIsError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [config, setConfig] = useState<DeployConfig | null>(null)
  const [branches, setBranches] = useState<string[]>([])
  const [branch, setBranch] = useState('')
  const [canDeploy, setCanDeploy] = useState(false)

  const name = effectiveProjectName(project)
  const hay = `${name} ${project.projectPath}`.toLowerCase()
  if (search.trim() && !hay.includes(search.trim().toLowerCase())) return null

  const load = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true)
    else setLoading(true)
    setSummaryIsError(false)

    try {
      if (!project.projectPath) {
        setSummary('Project folder missing — fix it in Settings.')
        setSummaryIsError(true)
        setConfig(null)
        return
      }
      const st = await window.deployHub.deploy.configStatus(project.projectPath)
      if (!st.ok || !st.config) {
        setSummary(st.error ?? 'No deploy.config.json — fix it in Settings.')
        setSummaryIsError(true)
        setConfig(null)
        return
      }
      setConfig(st.config)
      setSummary(st.summary ?? '')
      if (!project.keyPath) {
        setSummary((s) => s + '\nSSH key not set — open Settings.')
        setSummaryIsError(true)
        return
      }
      onLog(`[${name}] Fetching branches…`)
      try {
        const { branches: list, current } = await window.deployHub.git.branches(project.projectPath)
        setBranches(list)
        const pick = list.includes(current) ? current : list[0] ?? ''
        setBranch(pick)
        setCanDeploy(!!pick)
      } catch (ex) {
        const msg = (ex as Error).message
        setSummary('Git: ' + msg)
        setSummaryIsError(true)
        onLog(`✖ [${name}] ${msg}`)
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, project.projectPath, project.keyPath])

  return (
    <div className={`card${selected ? ' selected' : ''}`}>
      <button
        type="button"
        className="card-header card-header-block"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`${name} — ${selected ? 'selected' : 'select to deploy'}`}
      >
        <div className="card-title" title={name}>
          {name}
        </div>
        <div className="card-path" title={project.projectPath || undefined}>
          {project.projectPath || 'No folder selected'}
        </div>
        {loading ? (
          <div className="card-summary card-summary-loading" aria-live="polite">
            <span className="summary-status">
              <Spinner />
              Loading…
            </span>
            <div className="skeleton-line" aria-hidden />
          </div>
        ) : summaryIsError ? (
          <p className="callout callout-danger" role="alert">
            {summary}
          </p>
        ) : (
          <div className="card-summary">{summary}</div>
        )}
      </button>
      {selected && config && (
        <div className="card-details" onClick={(e) => e.stopPropagation()}>
          <select
            className="field"
            value={branch}
            disabled={busy || refreshing}
            onChange={(e) => {
              setBranch(e.target.value)
              setCanDeploy(!!e.target.value)
            }}
          >
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <div className="card-actions">
            <button
              type="button"
              className={`btn btn-primary${busy ? ' is-loading' : ''}`}
              disabled={busy || !canDeploy || refreshing}
              aria-busy={busy}
              onClick={() => onDeploy(config, branch)}
            >
              {busy && <Spinner />}
              <span className="btn-label">Deploy</span>
            </button>
            <button
              type="button"
              className={`btn${busy ? ' is-loading' : ''}`}
              disabled={busy || refreshing}
              aria-busy={busy}
              onClick={() => onLogs(config)}
            >
              {busy && <Spinner />}
              <span className="btn-label">Logs</span>
            </button>
            <button
              type="button"
              className={`btn btn-icon${refreshing ? ' is-loading' : ''}`}
              disabled={busy || refreshing}
              aria-busy={refreshing}
              onClick={() => load(true)}
              title="Refresh branches"
              aria-label="Refresh branches"
            >
              {refreshing ? <Spinner /> : <SyncIcon />}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}