import type { BrowserWindow, WebContents } from 'electron'

const ZOOM_STEP = 0.5
const ZOOM_MIN = -3
const ZOOM_MAX = 3

function isZoomModifier(input: Electron.Input): boolean {
  return (input.control || input.meta) && !input.alt
}

function isZoomInKey(input: Electron.Input): boolean {
  const code = input.code ?? ''
  const key = input.key ?? ''
  if (code === 'NumpadAdd' || key === 'Add') return true
  if (code === 'Equal') return true
  if (key === '+' || key === '=') return true
  return false
}

function isZoomOutKey(input: Electron.Input): boolean {
  const code = input.code ?? ''
  const key = input.key ?? ''
  if (code === 'Minus' || code === 'NumpadSubtract') return true
  if (key === '-' || key === '_') return true
  return false
}

function isZoomResetKey(input: Electron.Input): boolean {
  const code = input.code ?? ''
  const key = input.key ?? ''
  return code === 'Digit0' || code === 'Numpad0' || key === '0'
}

export function applyZoomIn(contents: WebContents): void {
  const level = contents.getZoomLevel()
  if (level < ZOOM_MAX) {
    contents.setZoomLevel(Math.min(ZOOM_MAX, level + ZOOM_STEP))
  }
}

export function applyZoomOut(contents: WebContents): void {
  const level = contents.getZoomLevel()
  if (level > ZOOM_MIN) {
    contents.setZoomLevel(Math.max(ZOOM_MIN, level - ZOOM_STEP))
  }
}

export function applyZoomReset(contents: WebContents): void {
  contents.setZoomLevel(0)
}

function zoomClick(fn: (wc: WebContents) => void) {
  return (_item: unknown, focusedWindow: BrowserWindow | undefined) => {
    const wc = focusedWindow?.webContents
    if (wc) fn(wc)
  }
}

export const zoomInMenuClick = zoomClick(applyZoomIn)
export const zoomOutMenuClick = zoomClick(applyZoomOut)
export const zoomResetMenuClick = zoomClick(applyZoomReset)

/** Reliable zoom when auto-hidden menu bar drops accelerators or focus is in listboxes/inputs. */
export function attachZoomShortcuts(contents: WebContents): void {
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !isZoomModifier(input)) return

    if (isZoomInKey(input)) {
      applyZoomIn(contents)
      event.preventDefault()
      return
    }

    if (isZoomOutKey(input)) {
      applyZoomOut(contents)
      event.preventDefault()
      return
    }

    if (isZoomResetKey(input)) {
      applyZoomReset(contents)
      event.preventDefault()
    }
  })
}