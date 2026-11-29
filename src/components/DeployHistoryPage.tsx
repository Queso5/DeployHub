import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { DeployHistoryEntry } from '@shared/deployHistory'
import type { SavedProject } from '@shared/types'
import { effectiveProjectName, ensureProjectEnvironments } from '@shared/types'
import { EnvironmentTabBar } from './EnvironmentTabBar'
import { describeSelection } from '@shared/nodeLabels'
import { DetailEmpty, DetailPane, ListPane, ListRow, SplitView } from './SplitView'
import { Icon } from './Icon'
import { Spinner } from './Spinner'

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

function latestEntryYearMonth(entries: DeployHistoryEntry[]): { year: string; month: string } | null {
  if (!entries.length) return null
  const sorted = [...entries].sort(
    (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)
  )
  const d = new Date(sorted[0].startedAt)
  if (Number.isNaN(d.getTime())) return null
  return { year: String(d.getFullYear()), month: String(d.getMonth() + 1) }
}

function latestMonthInYear(entries: DeployHistoryEntry[], year: string): string | null {
  const y = Number(year)
  let latest: Date | null = null
  for (const e of entries) {
    const d = new Date(e.startedAt)
    if (Number.isNaN(d.getTime()) || d.getFullYear() !== y) continue
    if (!latest || d > latest) latest = d
  }
  if (!latest) return null
  return String(latest.getMonth() + 1)
}

function formatWhen(iso: string): { date: string; time: string } {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { date: '—', time: '—' }
  return {
    date: d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
    time: d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }
}

type DeployHistoryDetailProps = {
  project: SavedProject
  entries: DeployHistoryEntry[]
  loading: boolean
  yearFilter: string
  monthFilter: string
  yearOptions: string[]
  monthOptions: { value: string; label: string }[]
  onYearChange: (value: string) => void
  onMonthChange: (value: string) => void
  selectedEnvironmentId: string
  onSelectEnvironment: (envId: string) => void
}

const DeployHistoryDetail = memo(function DeployHistoryDetail({
  project,
  entries,
  loading,
  yearFilter,
  monthFilter,
  yearOptions,
  monthOptions,
  onYearChange,
  onMonthChange,
  selectedEnvironmentId,
  onSelectEnvironment
}: DeployHistoryDetailProps) {
  const name = effectiveProjectName(project)
  const envs = ensureProjectEnvironments(project).environments ?? []

  return (
    <div className="deploy-history-detail detail-enter">
      <header className="deploy-history-detail-header">
        <h2 className="deploy-detail-title">{name}</h2>
        <p className="deploy-detail-path">{project.projectPath || 'No folder'}</p>

        {envs.length > 1 && (
          <div className="env-tab-bar-section">
            <span className="env-tab-bar-label">Environment</span>
            <EnvironmentTabBar
              environments={envs}
              selectedId={selectedEnvironmentId || envs[0].id}
              readOnly
              onSelect={onSelectEnvironment}
            />
          </div>
        )}

        {yearOptions.length > 0 && (
          <div className="deploy-history-filters" role="group" aria-label="Filter deployment history">
            <label className="deploy-history-filter">
              <span className="deploy-history-filter-label">Year</span>
              <div className="field-chevron-wrap">
                <select
                  className="field"
                  value={yearFilter}
                  aria-label="Filter by year"
                  onChange={(e) => onYearChange(e.target.value)}
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </label>
            <label className="deploy-history-filter">
              <span className="deploy-history-filter-label">Month</span>
              <div className="field-chevron-wrap">
                <select
                  className="field"
                  value={monthFilter}
                  aria-label="Filter by month"
                  onChange={(e) => onMonthChange(e.target.value)}
                  disabled={!monthOptions.length}
                >
                  {monthOptions.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </label>
          </div>
        )}

        <hr className="detail-divider" />
      </header>

      <div className="deploy-history-scroll">
        {loading ? (
          <div className="deploy-history-loading" role="status" aria-live="polite">
            <Spinner />
            <span>Loading history…</span>
          </div>
        ) : !entries.length ? (
          <p className="deploy-history-empty">
            {yearOptions.length
              ? 'No deployments recorded for the selected month.'
              : 'No deployment history for this project yet.'}
          </p>
        ) : (
          <ul className="deploy-history-list" aria-label="Deployment history">
            {entries.map((entry) => {
            const when = formatWhen(entry.startedAt)
            const ok = entry.status === 'success'
            return (
              <li key={entry.id} className="deploy-history-item">
                <div className="deploy-history-item-head">
                  <span className="deploy-history-when">
                    <span className="deploy-history-date">{when.date}</span>
                    <span className="deploy-history-time">{when.time}</span>
                  </span>
                  <span
                    className={`deploy-history-status${ok ? ' is-success' : ' is-failed'}`}
                    aria-label={ok ? 'Successful' : 'Failed'}
                  >
                    <Icon name={ok ? 'success' : 'error'} size={14} />
                    {ok ? 'Successful' : 'Failed'}
                  </span>
                </div>
                <dl className="deploy-history-meta">
                  {entry.environmentName && (
                    <div className="deploy-history-meta-row">
                      <dt>Environment</dt>
                      <dd>{entry.environmentName}</dd>
                    </div>
                  )}
                  <div className="deploy-history-meta-row">
                    <dt>Branch</dt>
                    <dd>{entry.branch || '—'}</dd>
                  </div>
                  <div className="deploy-history-meta-row">
                    <dt>Host</dt>
                    <dd>
                      {entry.host}
                      {entry.port !== 22 ? `:${entry.port}` : ''}
                    </dd>
                  </div>
                  {entry.nodeVersion != null && (
                    <div className="deploy-history-meta-row">
                      <dt>Node</dt>
                      <dd>{describeSelection(entry.nodeVersion)}</dd>
                    </div>
                  )}
                  {!ok && entry.failedStage && (
                    <div className="deploy-history-meta-row">
                      <dt>Failed at</dt>
                      <dd>{entry.failedStage}</dd>
                    </div>
                  )}
                  {!ok && entry.error && (
                    <div className="deploy-history-meta-row deploy-history-meta-error">
                      <dt>Error</dt>
                      <dd>{entry.error}</dd>
                    </div>
                  )}
                </dl>
              </li>
            )
            })}
          </ul>
        )}
      </div>
    </div>
  )
})

type DeployHistoryPageProps = {
  projects: SavedProject[]
  selectedId: string | null
  search: string
  onSearchChange: (value: string) => void
  onSelectId: (id: string) => void
  listWidth: number
  sidebarNav?: ReactNode
  output?: ReactNode
  outputStyle?: CSSProperties
  layoutResizing?: boolean
  onListWidthChange: (w: number) => void
  onResizing?: (active: boolean) => void
  onListWidthCommit?: (w: number) => void
  refreshKey: number
  selectedEnvironmentId?: string
  onSelectEnvironment: (envId: string) => void
}

export const DeployHistoryPage = memo(function DeployHistoryPage({
  projects,
  selectedId,
  search,
  onSearchChange,
  onSelectId,
  listWidth,
  sidebarNav,
  output,
  outputStyle,
  layoutResizing,
  onListWidthChange,
  onResizing,
  onListWidthCommit,
  refreshKey,
  selectedEnvironmentId,
  onSelectEnvironment
}: DeployHistoryPageProps) {
  const [allEntries, setAllEntries] = useState<DeployHistoryEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [yearFilter, setYearFilter] = useState('')
  const [monthFilter, setMonthFilter] = useState('')

  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase()
    return projects.filter((p) => {
      const name = effectiveProjectName(p)
      const hay = `${name} ${p.projectPath}`.toLowerCase()
      return !query || hay.includes(query)
    })
  }, [projects, search])

  const listOptionIds = useMemo(() => filteredProjects.map((p) => p.id), [filteredProjects])

  const selectedProject = useMemo(() => {
    if (selectedId == null) return null
    return projects.find((p) => p.id === selectedId) ?? null
  }, [projects, selectedId])

  const projectEnvironments = useMemo(() => {
    if (!selectedProject) return []
    return ensureProjectEnvironments(selectedProject).environments ?? []
  }, [selectedProject])

  const activeEnvironmentId = useMemo(() => {
    if (!projectEnvironments.length) return ''
    if (selectedEnvironmentId && projectEnvironments.some((e) => e.id === selectedEnvironmentId)) {
      return selectedEnvironmentId
    }
    return projectEnvironments[0].id
  }, [projectEnvironments, selectedEnvironmentId])

  const envScopedEntries = useMemo(() => {
    if (projectEnvironments.length <= 1) return allEntries
    return allEntries.filter((e) => !e.environmentId || e.environmentId === activeEnvironmentId)
  }, [allEntries, projectEnvironments.length, activeEnvironmentId])

  const loadHistory = useCallback(async (projectId: string) => {
    setLoading(true)
    try {
      const list = await window.deployHub.history.list(projectId)
      setAllEntries(list)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!selectedProject) {
      setAllEntries([])
      return
    }
    void loadHistory(selectedProject.id)
  }, [selectedProject, loadHistory, refreshKey])

  useEffect(() => {
    setYearFilter('')
    setMonthFilter('')
  }, [selectedId, activeEnvironmentId])

  useEffect(() => {
    if (loading || !envScopedEntries.length) return
    setYearFilter((prev) => {
      if (prev) return prev
      return latestEntryYearMonth(envScopedEntries)?.year ?? ''
    })
  }, [loading, envScopedEntries])

  const yearOptions = useMemo(() => {
    const years = new Set<number>()
    for (const e of envScopedEntries) {
      const d = new Date(e.startedAt)
      if (!Number.isNaN(d.getTime())) years.add(d.getFullYear())
    }
    return [...years].sort((a, b) => b - a).map(String)
  }, [envScopedEntries])

  const monthOptions = useMemo(() => {
    if (!yearFilter) return [] as { value: string; label: string }[]
    const year = Number(yearFilter)
    const months = new Set<number>()
    for (const e of envScopedEntries) {
      const d = new Date(e.startedAt)
      if (Number.isNaN(d.getTime()) || d.getFullYear() !== year) continue
      months.add(d.getMonth())
    }
    return [...months]
      .sort((a, b) => a - b)
      .map((m) => ({ value: String(m + 1), label: MONTH_NAMES[m] }))
  }, [envScopedEntries, yearFilter])

  useEffect(() => {
    if (!yearFilter || loading || !envScopedEntries.length) return
    setMonthFilter((prev) => {
      if (prev && monthOptions.some((m) => m.value === prev)) return prev
      return latestMonthInYear(envScopedEntries, yearFilter) ?? monthOptions[0]?.value ?? ''
    })
  }, [yearFilter, monthOptions, envScopedEntries, loading])

  const filteredEntries = useMemo(() => {
    if (!yearFilter || !monthFilter) return []
    const year = Number(yearFilter)
    const month = Number(monthFilter)
    return envScopedEntries.filter((e) => {
      const d = new Date(e.startedAt)
      if (Number.isNaN(d.getTime())) return false
      return d.getFullYear() === year && d.getMonth() + 1 === month
    })
  }, [envScopedEntries, yearFilter, monthFilter])

  const onYearChange = useCallback(
    (value: string) => {
      setYearFilter(value)
      setMonthFilter(latestMonthInYear(envScopedEntries, value) ?? '')
    },
    [envScopedEntries]
  )

  const listRows = useMemo(
    () =>
      filteredProjects.map((p) => (
        <ListRow
          key={p.id}
          id={p.id}
          selected={p.id === selectedId}
          title={effectiveProjectName(p)}
          subtitle={p.projectPath || 'No folder selected'}
          onSelectId={onSelectId}
        />
      )),
    [filteredProjects, selectedId, onSelectId]
  )

  return (
    <SplitView
      listWidth={listWidth}
      sidebarNav={sidebarNav}
      output={output}
      outputStyle={outputStyle}
      layoutResizing={layoutResizing}
      onListWidthChange={onListWidthChange}
      onResizing={onResizing}
      onListWidthCommit={onListWidthCommit}
      list={
        <ListPane
          ariaLabel="Projects"
          selectedId={selectedId}
          optionIds={listOptionIds}
          onSelect={onSelectId}
          header={
            <input
              className="search"
              placeholder="Search projects…"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          }
        >
          {!projects.length && (
            <div className="empty-state">
              <Icon name="repo" size={32} className="empty-state-icon" />
              <p>Add a project under Projects to see deployment history.</p>
            </div>
          )}
          {listRows}
        </ListPane>
      }
      detail={
        <DetailPane>
          {selectedProject ? (
            <DeployHistoryDetail
              project={selectedProject}
              entries={filteredEntries}
              loading={loading}
              yearFilter={yearFilter}
              monthFilter={monthFilter}
              yearOptions={yearOptions}
              monthOptions={monthOptions}
              onYearChange={onYearChange}
              onMonthChange={setMonthFilter}
              selectedEnvironmentId={activeEnvironmentId}
              onSelectEnvironment={onSelectEnvironment}
            />
          ) : (
            <DetailEmpty>
              <Icon name="clock" size={32} className="empty-state-icon" />
              <p>Select a project to view deployment history.</p>
            </DetailEmpty>
          )}
        </DetailPane>
      }
    />
  )
})