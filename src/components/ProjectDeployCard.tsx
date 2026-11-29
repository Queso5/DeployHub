import { memo, useEffect, useRef, useState } from 'react'
import type { DeployConfig, SavedProject } from '@shared/types'
import { effectiveProjectName } from '@shared/types'
import { systemPathChoice } from '@shared/nodeLabels'
import { getBranchCache, pickDefaultBranch, setBranchCache } from '../branchCache'
import { Icon } from './Icon'
import { Spinner } from './Spinner'
import { EnvironmentTabBar } from './EnvironmentTabBar'

type Props = {
  project: SavedProject
  deployBusy: boolean
  isActiveDeploy: boolean
  logsBusy: boolean
  nodeKeys: string[]
  nodeLabels: string[]
  /** Currently selected environment id (managed by App) */
  selectedEnvironmentId?: string
  onNodeVersionChange: (projectId: string, versionKey: string) => void
  onDeploy: (config: DeployConfig, branch: string, environmentId: string) => void
  onAbortDeploy: () => void
  onLogs: (config: DeployConfig) => void
  onLog: (line: string) => void
  onConfigureEmails: () => void
  onSelectEnvironment: (projectId: string, envId: string) => void
}

export const ProjectDeployCard = memo(function ProjectDeployCard({
  project,
  deployBusy,
  isActiveDeploy,
  logsBusy,
  nodeKeys,
  nodeLabels,
  selectedEnvironmentId,
  onNodeVersionChange,
  onDeploy,
  onAbortDeploy,
  onLogs,
  onLog,
  onConfigureEmails,
  onSelectEnvironment
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuBtnRef = useRef<HTMLButtonElement>(null)
  const actionBusy = (deployBusy && !isActiveDeploy) || logsBusy
  const [summary, setSummary] = useState('')
  const [summaryIsError, setSummaryIsError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [config, setConfig] = useState<DeployConfig | null>(null)
  const [branches, setBranches] = useState<string[]>([])
  const [branch, setBranch] = useState('')
  const [canDeploy, setCanDeploy] = useState(false)

  const loadRef = useRef<(isRefresh: boolean) => Promise<void>>(async () => {})

  useEffect(() => {
    if (!menuOpen) return
    const onDocMouseDown = (e: MouseEvent) => {
      const root = menuRef.current
      if (root && !root.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        menuBtnRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDocMouseDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const name = effectiveProjectName(project)
  const pathLabel = project.projectPath || 'No folder selected'
  const selectedNodeKey = project.buildNodeVersion?.trim() || systemPathChoice
  let nodeSelectIndex = nodeKeys.indexOf(selectedNodeKey)
  if (nodeSelectIndex < 0) nodeSelectIndex = 0
  const showNodeSelect = !!config && config.frontends.length > 0

  const envs = project.environments ?? []
  const activeEnv = envs.find((e) => e.id === selectedEnvironmentId) ?? envs[0]

  useEffect(() => {
    let cancelled = false

    const applyBranches = (list: string[], current: string) => {
      if (cancelled) return
      setBranches(list)
      const pick = pickDefaultBranch(list, current)
      setBranch(pick)
      setCanDeploy(!!pick)
    }

    const load = async (isRefresh: boolean) => {
      if (isRefresh) setRefreshing(true)
      else setLoading(true)
      if (!isRefresh) setSummaryIsError(false)

      try {
        if (!project.projectPath) {
          if (cancelled) return
          setSummary('Project folder missing — fix it in Settings.')
          setSummaryIsError(true)
          setConfig(null)
          return
        }

        const st = await window.deployHub.deploy.configStatus(project.projectPath, activeEnv?.configRelPath)
        if (cancelled) return

        if (!st.ok || !st.config) {
          setSummary(st.error ?? 'No deploy.config.json — fix it in Settings.')
          setSummaryIsError(true)
          setConfig(null)
          return
        }

        setConfig(st.config)
        setSummary(st.summary ?? '')

        if (!project.keyPath?.trim() && !project.sshKeyId?.trim()) {
          setSummary((s) => s + '\nSSH key not set — open Settings.')
          setSummaryIsError(true)
          return
        }

        let usedCache = false
        if (!isRefresh) {
          const cached = getBranchCache(project.projectPath)
          if (cached) {
            applyBranches(cached.branches, cached.current)
            usedCache = true
            setLoading(false)
          }
        }

        if (isRefresh) onLog(`[${name}] Refreshing branches…`)
        try {
          const { branches: list, current } = await window.deployHub.git.branches(project.projectPath)
          if (cancelled) return
          setBranchCache(project.projectPath, list, current)
          applyBranches(list, current)
          if (isRefresh) onLog(`[${name}] ${list.length} branch(es).`)
        } catch (ex) {
          if (cancelled) return
          const msg = (ex as Error).message
          setSummary('Git: ' + msg)
          setSummaryIsError(true)
          onLog(`✖ [${name}] ${msg}`)
          if (!usedCache) {
            setBranches([])
            setBranch('')
            setCanDeploy(false)
          }
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    }

    loadRef.current = load
    void load(false)

    return () => {
      cancelled = true
    }
  }, [project.id, project.projectPath, project.keyPath, project.sshKeyId, name, onLog, activeEnv?.id, activeEnv?.configRelPath])

  if (!envs.length) {
    return (
      <article className="deploy-detail">
        <h2 className="deploy-detail-title">{name}</h2>
        <p className="deploy-detail-path">{pathLabel}</p>
        <p className="callout callout-inline">Add at least one environment under Projects before deploying.</p>
      </article>
    )
  }

  return (
    <article className="deploy-detail">
      <div className="deploy-detail-title-row">
        <h2 className="deploy-detail-title tooltip-host" data-tooltip={name}>
          <span className="truncate">{name}</span>
        </h2>
        <div className="deploy-detail-menu-wrap" ref={menuRef}>
          <button
            ref={menuBtnRef}
            type="button"
            className="btn btn-icon btn-ghost"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Project options"
            disabled={actionBusy}
            data-tooltip="Project options"
            data-tooltip-pos="bottom"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <Icon name="gear" />
          </button>
          {menuOpen ? (
            <div role="menu" className="deploy-detail-menu">
              <button
                type="button"
                role="menuitem"
                className="deploy-detail-menu-item"
                onClick={() => {
                  setMenuOpen(false)
                  onConfigureEmails()
                }}
              >
                Configure emails
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <p className="deploy-detail-path tooltip-host" data-tooltip={project.projectPath || undefined}>
        <span className="truncate">{pathLabel}</span>
      </p>
      <div className="env-tab-bar-section">
        <span className="env-tab-bar-label">Environment</span>
        <EnvironmentTabBar
          environments={envs}
          selectedId={activeEnv?.id ?? ''}
          readOnly
          onSelect={(id) => onSelectEnvironment(project.id, id)}
        />
      </div>
      <hr className="detail-divider" />
      {loading ? (
        <div className="card-summary card-summary-loading" aria-live="polite">
          <span className="summary-status">
            <Spinner />
            Loading…
          </span>
          <div className="skeleton-line" aria-hidden />
        </div>
      ) : summaryIsError ? (
        <p className="callout callout-danger callout-with-icon" role="alert">
          <Icon name="error" className="callout-icon callout-icon-error" />
          <span>{summary}</span>
        </p>
      ) : (
        <div className="card-summary">{summary}</div>
      )}
      {config && (
        <div className="deploy-detail-actions">
          <div className="deploy-branch-field">
            <span className="deploy-branch-label">
              <Icon name="git-branch" />
              Branch
            </span>
            <div className="field-chevron-wrap">
              <select
                className="field"
                value={branch}
                disabled={actionBusy || refreshing}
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
            </div>
          </div>
          <div className="deploy-actions-bar">
            {showNodeSelect && (
              <label className="deploy-node-field">
                <span className="deploy-node-label">Node version</span>
                <div className="field-chevron-wrap">
                  <select
                    className="field deploy-node-select"
                    value={nodeSelectIndex}
                    disabled={actionBusy || refreshing}
                    onChange={(e) => {
                      const i = Number(e.target.value)
                      onNodeVersionChange(project.id, nodeKeys[i] ?? systemPathChoice)
                    }}
                  >
                    {nodeKeys.map((key, i) => (
                      <option key={`node-${i}-${key || 'system'}`} value={i}>
                        {nodeLabels[i]}
                      </option>
                    ))}
                  </select>
                </div>
              </label>
            )}
            <div className="card-actions deploy-detail-buttons">
              <button
                type="button"
                className={`btn btn-icon${refreshing ? ' is-loading' : ''}`}
                disabled={actionBusy || refreshing}
                aria-busy={refreshing}
                onClick={() => void loadRef.current(true)}
                data-tooltip="Refresh branches"
                data-tooltip-pos="bottom"
                aria-label="Refresh branches"
              >
                {refreshing ? <Spinner /> : <Icon name="refresh" />}
              </button>
              <button
                type="button"
                className={`btn${logsBusy ? ' is-loading' : ''}`}
                disabled={actionBusy || refreshing}
                aria-busy={logsBusy}
                onClick={() => onLogs(config)}
              >
                {logsBusy ? <Spinner /> : <Icon name="terminal" />}
                <span className="btn-label">Logs</span>
              </button>
              {isActiveDeploy ? (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={refreshing}
                  onClick={onAbortDeploy}
                >
                  <span className="btn-label">Abort</span>
                </button>
              ) : (
                <button
                  type="button"
                  className={`btn btn-primary${deployBusy ? ' is-loading' : ''}`}
                  disabled={actionBusy || !canDeploy || refreshing}
                  aria-busy={deployBusy}
                  onClick={() => onDeploy(config, branch, activeEnv?.id ?? '')}
                >
                  {deployBusy && <Spinner />}
                  <span className="btn-label">Deploy</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  )
})