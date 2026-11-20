const KEYS = {
  sidebarWidth: 'deployhub.layout.sidebarWidth',
  outputHeight: 'deployhub.layout.outputHeight',
  outputCollapsed: 'deployhub.layout.outputCollapsed'
} as const

export const LAYOUT_DEFAULTS = {
  sidebarWidth: 240,
  outputHeight: 168,
  outputCollapsed: false
} as const

export type StoredLayout = {
  sidebarWidth: number
  outputHeight: number
  outputCollapsed: boolean
}

function readNumber(key: string, fallback: number, min: number, max: number): number {
  const raw = localStorage.getItem(key)
  if (raw == null) return fallback
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function readCollapsed(fallback: boolean): boolean {
  const raw = localStorage.getItem(KEYS.outputCollapsed)
  if (raw == null) return fallback
  return raw === 'true' || raw === '1'
}

export function loadStoredLayout(
  sidebarMin: number,
  sidebarMax: number,
  outputMin: number,
  outputMax: number
): StoredLayout {
  try {
    return {
      sidebarWidth: readNumber(
        KEYS.sidebarWidth,
        LAYOUT_DEFAULTS.sidebarWidth,
        sidebarMin,
        sidebarMax
      ),
      outputHeight: readNumber(
        KEYS.outputHeight,
        LAYOUT_DEFAULTS.outputHeight,
        outputMin,
        outputMax
      ),
      outputCollapsed: readCollapsed(LAYOUT_DEFAULTS.outputCollapsed)
    }
  } catch {
    return { ...LAYOUT_DEFAULTS }
  }
}

export function saveStoredLayout(patch: Partial<StoredLayout>): void {
  try {
    if (patch.sidebarWidth != null) {
      localStorage.setItem(KEYS.sidebarWidth, String(patch.sidebarWidth))
    }
    if (patch.outputHeight != null) {
      localStorage.setItem(KEYS.outputHeight, String(patch.outputHeight))
    }
    if (patch.outputCollapsed != null) {
      localStorage.setItem(KEYS.outputCollapsed, patch.outputCollapsed ? 'true' : 'false')
    }
  } catch {
    /* ignore quota / privacy mode */
  }
}