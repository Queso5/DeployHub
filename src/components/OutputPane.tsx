import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react'
import { Icon } from './Icon'
import { LAYOUT_DEFAULTS, saveStoredLayout } from '../layoutStorage'
import { getSnapshot, subscribe } from '../logStore'

const OUTPUT_MIN = 88
const OUTPUT_MAX = 520

type ManualResizeRowProps = {
  height: number
  onHeight: (h: number) => void
  onResizing?: (active: boolean) => void
  onLayoutCommit?: (h: number) => void
}

function ManualResizeRow({ height, onHeight, onResizing, onLayoutCommit }: ManualResizeRowProps) {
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

type OutputPaneProps = {
  sectionId: string
  layoutTargetRef?: RefObject<HTMLElement | null>
  outputExpanded: boolean
  outputHeight: number
  liveLogsProjectName?: string | null
  deployInProgress?: boolean
  onAbortDeploy?: () => void
  onToggleExpanded: () => void
  onHeightChange: (h: number) => void
  onResizing?: (active: boolean) => void
}

export function OutputPane({
  sectionId,
  outputExpanded,
  outputHeight,
  liveLogsProjectName,
  deployInProgress = false,
  onAbortDeploy,
  onToggleExpanded,
  onHeightChange,
  onResizing
}: OutputPaneProps) {
  const logText = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const logRef = useRef<HTMLPreElement>(null)

  useEffect(() => {
    const el = logRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 24
    if (nearBottom) el.scrollTo(0, el.scrollHeight)
  }, [logText])

  return (
    <section id={sectionId} className={`output-pane${outputExpanded ? '' : ' collapsed'}`}>
      {outputExpanded && (
        <ManualResizeRow
          height={outputHeight}
          onHeight={onHeightChange}
          onResizing={onResizing}
          onLayoutCommit={(h) => saveStoredLayout({ outputHeight: h })}
        />
      )}
      <div
        className={`output-header${liveLogsProjectName ? ' is-live-logs' : ''}${deployInProgress ? ' is-deploying' : ''}`}
      >
        <div className="output-header-start">
          <button
            type="button"
            className="btn btn-icon output-expand"
            onClick={onToggleExpanded}
            aria-expanded={outputExpanded}
            aria-controls={sectionId}
            aria-label={outputExpanded ? 'Collapse terminal' : 'Expand terminal'}
            title={outputExpanded ? 'Collapse terminal' : 'Expand terminal'}
          >
            <Icon
              name="chevron-down"
              className={`output-expand-chevron${!outputExpanded ? ' is-collapsed' : ''}`}
            />
          </button>
          <span className="output-header-title">Terminal</span>
        </div>
        <div className="output-header-actions">
          {liveLogsProjectName ? (
            <button type="button" className="btn output-stop" onClick={() => window.deployHub.deploy.stop()}>
              <Icon name="stop" />
              Stop logs
            </button>
          ) : null}
          {deployInProgress && onAbortDeploy ? (
            <button type="button" className="btn btn-danger output-stop" onClick={onAbortDeploy}>
              <Icon name="stop" />
              Abort deploy
            </button>
          ) : null}
        </div>
      </div>
      {outputExpanded && (
        <pre ref={logRef} className="output-log" aria-label="Terminal log">
          {logText}
        </pre>
      )}
    </section>
  )
}