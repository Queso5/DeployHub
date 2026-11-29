import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { DeployHistoryEntry } from '@shared/deployHistory'
import type { SavedProject } from '@shared/types'
import { effectiveProjectName } from '@shared/types'
import { describeSelection } from '@shared/nodeLabels'
import { DetailEmpty, DetailPane, ListPane, ListRow, SplitView } from './SplitView'
import { Icon } from './Icon'
import { Spinner } from './Spinner'

const ALL_YEARS = ''
const ALL_MONTHS = ''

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
  onMonthChange
}: DeployHistoryDetailProps) {
  const name = effectiveProjectName(project)

  return (
    <div className="deploy-history-detail detail-enter">
      <h2 className="deploy-detail-title">{name}</h2>
      <p className="deploy-detail-path">{project.projectPath || 'No folder'}</p>

      <div className="deploy-history-filters" role="group" aria-label="Filter deployment history">
        <label className="deploy-history-filter">
          <span className="deploy-history-filter-label">Year</span>
          <select
            className="field"
            value={yearFilter}
            aria-label="Filter by year"
            onChange={(e) => onYearChange(e.target.value)}
          >
            <option value={ALL_YEARS}>All years</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <label className="deploy-history-filter">
          <span className="deploy-history-filter-label">Month</span>
          <select
            className="field"
            value={monthFilter}
            aria-label="Filter by month"
            onChange={(e) => onMonthChange(e.target.value)}
            disabled={!yearFilter}
          >
            <option value={ALL_MONTHS}>All months</option>
            {monthOptions.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <hr className="detail-divider" />

      {loading ? (
        <div className="deploy-history-loading" role="status" aria-live="polite">
          <Spinner />
          <span>Loading history…</span>
        </div>
      ) : !entries.length ? (
        <p className="deploy-history-empty">No deployments recorded for the selected filters.</p>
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
  refreshKey
}: DeployHistoryPageProps) {
  const [allEntries, setAllEntries] = useState<DeployHistoryEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [yearFilter, setYearFilter] = useState(ALL_YEARS)
  const [monthFilter, setMonthFilter] = useState(ALL_MONTHS)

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
    setYearFilter(ALL_YEARS)
    setMonthFilter(ALL_MONTHS)
  }, [selectedId])

  const yearOptions = useMemo(() => {
    const years = new Set<number>()
    for (const e of allEntries) {
      const d = new Date(e.startedAt)
      if (!Number.isNaN(d.getTime())) years.add(d.getFullYear())
    }
    return [...years].sort((a, b) => b - a).map(String)
  }, [allEntries])

  const monthOptions = useMemo(() => {
    if (!yearFilter) return []
    const year = Number(yearFilter)
    const months = new Set<number>()
    for (const e of allEntries) {
      const d = new Date(e.startedAt)
      if (Number.isNaN(d.getTime()) || d.getFullYear() !== year) continue
      months.add(d.getMonth())
    }
    return [...months]
      .sort((a, b) => a - b)
      .map((m) => ({ value: String(m + 1), label: MONTH_NAMES[m] }))
  }, [allEntries, yearFilter])

  const filteredEntries = useMemo(() => {
    return allEntries.filter((e) => {
      const d = new Date(e.startedAt)
      if (Number.isNaN(d.getTime())) return false
      if (yearFilter && d.getFullYear() !== Number(yearFilter)) return false
      if (monthFilter && d.getMonth() + 1 !== Number(monthFilter)) return false
      return true
    })
  }, [allEntries, yearFilter, monthFilter])

  const onYearChange = useCallback((value: string) => {
    setYearFilter(value)
    setMonthFilter(ALL_MONTHS)
  }, [])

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