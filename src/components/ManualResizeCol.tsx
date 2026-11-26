import type { RefObject } from 'react'
import { LAYOUT_DEFAULTS } from '../layoutStorage'
import { startLayoutPointerDrag } from '../dragLayoutResize'

export const LIST_PANE_MIN = 220
export const LIST_PANE_MAX = 420

type Props = {
  width: number
  layoutTargetRef: RefObject<HTMLElement | null>
  onWidth: (w: number) => void
  onResizing?: (active: boolean) => void
  onLayoutCommit?: (w: number) => void
}

export function ManualResizeCol({
  width,
  layoutTargetRef,
  onWidth,
  onResizing,
  onLayoutCommit
}: Props) {
  const clamp = (w: number) => Math.min(LIST_PANE_MAX, Math.max(LIST_PANE_MIN, w))

  const resetDefault = () => {
    const w = LAYOUT_DEFAULTS.sidebarWidth
    onWidth(w)
    onLayoutCommit?.(w)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const grip = e.currentTarget
    startLayoutPointerDrag({
      pointerId: e.pointerId,
      grip,
      targetRef: layoutTargetRef,
      cssVar: '--split-list-width',
      startValue: width,
      startClient: e.clientX,
      clamp,
      valueFromPointer: (startW, startX, clientX) => startW + (clientX - startX),
      clientPos: (ev) => ev.clientX,
      onResizing,
      onEnd: (final) => {
        onWidth(final)
        onLayoutCommit?.(final)
      }
    })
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
      onWidth(LIST_PANE_MIN)
    } else if (e.key === 'End') {
      e.preventDefault()
      onWidth(LIST_PANE_MAX)
    }
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize list pane"
      aria-valuemin={LIST_PANE_MIN}
      aria-valuemax={LIST_PANE_MAX}
      aria-valuenow={width}
      tabIndex={0}
      className="resize-col"
      onPointerDown={onPointerDown}
      onDoubleClick={resetDefault}
      onKeyDown={onKeyDown}
    />
  )
}