import {
  memo,
  useCallback,
  useMemo,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { ManualResizeCol } from './ManualResizeCol'

type SplitViewProps = {
  list: ReactNode
  detail: ReactNode
  sidebarNav?: ReactNode
  output?: ReactNode
  outputStyle?: CSSProperties
  layoutResizing?: boolean
  listWidth: number
  onListWidthChange: (w: number) => void
  onResizing?: (active: boolean) => void
  onListWidthCommit?: (w: number) => void
}

export const SplitView = memo(function SplitView({
  list,
  detail,
  sidebarNav,
  output,
  outputStyle,
  layoutResizing = false,
  listWidth,
  onListWidthChange,
  onResizing,
  onListWidthCommit
}: SplitViewProps) {
  const splitRef = useRef<HTMLDivElement>(null)
  const style = useMemo(
    () =>
      ({
        '--split-list-width': `${listWidth}px`,
        ...outputStyle
      }) as CSSProperties,
    [listWidth, outputStyle]
  )

  return (
    <div
      ref={splitRef}
      className={`split-view${output != null ? ' has-output' : ''}${layoutResizing ? ' is-resizing' : ''}`}
      style={style}
    >
      <div className="split-view-list">
        <div className="split-view-list-main">{list}</div>
        {sidebarNav}
      </div>
      <ManualResizeCol
        width={listWidth}
        layoutTargetRef={splitRef}
        onWidth={onListWidthChange}
        onResizing={onResizing}
        onLayoutCommit={onListWidthCommit}
      />
      <div className="split-view-detail">{detail}</div>
      {output != null ? <div className="split-view-output">{output}</div> : null}
    </div>
  )
})

type ListPaneProps = {
  header?: ReactNode
  footer?: ReactNode
  children: ReactNode
  ariaLabel: string
  selectedId: string | null
  optionIds: string[]
  onSelect: (id: string) => void
}

export const ListPane = memo(function ListPane({
  header,
  footer,
  children,
  ariaLabel,
  selectedId,
  optionIds,
  onSelect
}: ListPaneProps) {
  const onKeyListNavigate = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (!optionIds.length) return
      const idx = optionIds.findIndex((id) => id === selectedId)
      let next = idx >= 0 ? idx : 0
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        next = Math.min(optionIds.length - 1, idx < 0 ? 0 : idx + 1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        next = Math.max(0, idx <= 0 ? 0 : idx - 1)
      } else if (e.key === 'Home') {
        e.preventDefault()
        next = 0
      } else if (e.key === 'End') {
        e.preventDefault()
        next = optionIds.length - 1
      } else {
        return
      }
      onSelect(optionIds[next])
    },
    [optionIds, selectedId, onSelect]
  )

  return (
    <div className="list-pane">
      {header != null && <div className="list-pane-header">{header}</div>}
      <div
        className="list-pane-body"
        role="listbox"
        aria-label={ariaLabel}
        tabIndex={optionIds.length ? 0 : -1}
        onKeyDown={onKeyListNavigate}
      >
        {children}
      </div>
      {footer != null && <div className="list-pane-footer">{footer}</div>}
    </div>
  )
})

type ListRowProps = {
  id: string
  selected: boolean
  streaming?: boolean
  onSelectId: (id: string) => void
  title: string
  subtitle: string
  trailing?: ReactNode
}

export const ListRow = memo(function ListRow({
  id,
  selected,
  streaming = false,
  onSelectId,
  title,
  subtitle,
  trailing
}: ListRowProps) {
  return (
    <button
      type="button"
      id={`list-option-${id}`}
      role="option"
      aria-selected={selected}
      aria-busy={streaming || undefined}
      className={`list-row${selected ? ' selected' : ''}${streaming ? ' is-streaming' : ''}`}
      onClick={() => onSelectId(id)}
    >
      <span className="list-row-main">
        <span className="list-row-title tooltip-host" data-tooltip={title}>
          <span className="truncate">{title}</span>
        </span>
        <span className="list-row-subtitle tooltip-host" data-tooltip={subtitle}>
          <span className="truncate">{subtitle}</span>
        </span>
      </span>
      {trailing != null && <span className="list-row-trailing">{trailing}</span>}
    </button>
  )
})

export function DetailPane({ children }: { children: ReactNode }) {
  return <div className="detail-pane">{children}</div>
}

export function DetailEmpty({ children }: { children: ReactNode }) {
  return <div className="detail-empty">{children}</div>
}