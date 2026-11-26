import type { RefObject } from 'react'

type StartLayoutDragOptions = {
  pointerId: number
  grip: HTMLElement
  targetRef: RefObject<HTMLElement | null>
  cssVar: string
  startValue: number
  startClient: number
  clamp: (value: number) => number
  valueFromPointer: (startValue: number, startClient: number, clientPos: number) => number
  clientPos: (ev: PointerEvent) => number
  onResizing?: (active: boolean) => void
  onEnd: (finalValue: number) => void
}

export function startLayoutPointerDrag(options: StartLayoutDragOptions): void {
  const target = options.targetRef.current
  if (!target) return

  const grip = options.grip
  let lastValue = options.startValue
  let rafId: number | null = null
  let ended = false

  const writeLive = (value: number) => {
    target.style.setProperty(options.cssVar, `${value}px`)
    grip.setAttribute('aria-valuenow', String(Math.round(value)))
  }

  const flushFrame = () => {
    rafId = null
    writeLive(lastValue)
  }

  const scheduleWrite = () => {
    if (rafId != null) return
    rafId = requestAnimationFrame(flushFrame)
  }

  const finish = () => {
    if (ended) return
    ended = true
    if (rafId != null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    writeLive(lastValue)
    grip.removeEventListener('pointermove', onPointerMove)
    grip.removeEventListener('pointerup', onPointerUp)
    grip.removeEventListener('pointercancel', onPointerCancel)
    window.removeEventListener('blur', onBlur)
    try {
      if (grip.hasPointerCapture(options.pointerId)) {
        grip.releasePointerCapture(options.pointerId)
      }
    } catch {
      /* ignore */
    }
    options.onResizing?.(false)
    options.onEnd(lastValue)
  }

  const onPointerMove = (ev: PointerEvent) => {
    if (ev.pointerId !== options.pointerId) return
    lastValue = options.clamp(
      options.valueFromPointer(options.startValue, options.startClient, options.clientPos(ev))
    )
    scheduleWrite()
  }

  const onPointerUp = (ev: PointerEvent) => {
    if (ev.pointerId !== options.pointerId) return
    finish()
  }

  const onPointerCancel = (ev: PointerEvent) => {
    if (ev.pointerId !== options.pointerId) return
    finish()
  }

  const onBlur = () => finish()

  options.onResizing?.(true)
  try {
    grip.setPointerCapture(options.pointerId)
  } catch {
    /* fallback: window listeners still run */
  }

  writeLive(lastValue)
  grip.addEventListener('pointermove', onPointerMove)
  grip.addEventListener('pointerup', onPointerUp)
  grip.addEventListener('pointercancel', onPointerCancel)
  window.addEventListener('blur', onBlur)
}