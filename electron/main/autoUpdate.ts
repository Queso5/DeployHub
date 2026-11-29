import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStateEvent } from '@shared/updateIpc'

declare const __DEPLOYHUB_GH_UPDATE_TOKEN__: string

let enabled = false
let checking = false
let manualCheckPending = false
let lastCheckBackground = false
let startupCheckDone = false
let getWin: () => BrowserWindow | null = () => null
let isDeployBusy: () => boolean = () => false

/** Fine-grained PATs (github_pat_…) require Bearer; classic ghp_ accepts token or Bearer. */
function applyGithubUpdateAuth(token: string): void {
  process.env.GH_TOKEN = token
  autoUpdater.requestHeaders =
    token.startsWith('github_pat_') ?
      { Authorization: `Bearer ${token}` }
    : { Authorization: `token ${token}` }
}

function formatUpdateError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (message.includes('404') && message.includes('authentication token')) {
    return (
      'GitHub could not read releases for the private DeployHub repo (404). ' +
      'Use a read-only token with Contents access, embed it at build time, and reinstall if you changed tokens.'
    )
  }
  if (message.includes('401') || message.includes('403')) {
    return 'GitHub rejected the update token. Create a new read-only token, rebuild the installer, and reinstall.'
  }
  const first = message.split('\n').find((line) => line.trim()) ?? message
  return first.length > 320 ? `${first.slice(0, 317)}…` : first
}

function formatReleaseNotes(notes: unknown): string {
  if (!notes) return ''
  if (typeof notes === 'string') return notes
  if (Array.isArray(notes)) {
    return notes
      .map((entry) => {
        if (typeof entry === 'string') return entry
        if (entry && typeof entry === 'object' && 'note' in entry) {
          return String((entry as { note?: string }).note ?? '')
        }
        return ''
      })
      .filter(Boolean)
      .join('\n\n')
  }
  return String(notes)
}

function sendState(payload: UpdateStateEvent): void {
  getWin()?.webContents.send('update:state', payload)
}

async function runCheck(options?: {
  background?: boolean
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!enabled) return { ok: false, error: 'Auto-update is not available in this build.' }
  if (checking) return { ok: false, error: 'An update check is already in progress.' }
  const background = options?.background ?? false
  lastCheckBackground = background
  checking = true
  if (!background) sendState({ phase: 'checking' })
  try {
    await autoUpdater.checkForUpdates()
    return { ok: true }
  } catch (err) {
    checking = false
    const message = formatUpdateError(err)
    if (background) {
      console.warn('[DeployHub] background update check failed:', message)
    } else {
      sendState({ phase: 'error', message })
    }
    return { ok: false, error: message }
  }
}

function waitForDeployIdleThenCheck(): void {
  const attempt = (): void => {
    if (isDeployBusy()) {
      setTimeout(attempt, 5000)
      return
    }
    void runCheck({ background: true })
  }
  attempt()
}

function scheduleStartupCheck(): void {
  if (startupCheckDone) return
  const win = getWin()
  if (!win) return

  const start = (): void => {
    if (startupCheckDone) return
    startupCheckDone = true
    waitForDeployIdleThenCheck()
  }

  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(start, 4000)
    })
  } else {
    setTimeout(start, 4000)
  }
}

export function initAutoUpdate(
  getMainWindow: () => BrowserWindow | null,
  options: { isDeployBusy: () => boolean }
): void {
  getWin = getMainWindow
  isDeployBusy = options.isDeployBusy

  if (!app.isPackaged) return

  const token = typeof __DEPLOYHUB_GH_UPDATE_TOKEN__ === 'string' ? __DEPLOYHUB_GH_UPDATE_TOKEN__.trim() : ''
  if (!token) {
    console.warn('[DeployHub] DEPLOYHUB_GH_UPDATE_TOKEN was not set at build time; auto-update disabled.')
    return
  }

  enabled = true
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  applyGithubUpdateAuth(token)

  autoUpdater.on('update-not-available', () => {
    checking = false
    const currentVersion = app.getVersion()
    sendState({ phase: 'notAvailable', currentVersion })
    if (manualCheckPending) {
      manualCheckPending = false
      const options = {
        type: 'info' as const,
        title: 'DeployHub',
        message: 'You’re up to date',
        detail: `DeployHub ${currentVersion} is the latest release.`
      }
      const parent = getWin()
      if (parent) void dialog.showMessageBox(parent, options)
      else void dialog.showMessageBox(options)
    }
  })

  autoUpdater.on('update-available', (info) => {
    checking = false
    manualCheckPending = false
    sendState({
      phase: 'available',
      currentVersion: app.getVersion(),
      version: info.version,
      releaseNotes: formatReleaseNotes(info.releaseNotes)
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    sendState({
      phase: 'downloading',
      percent: progress.percent
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    sendState({
      phase: 'ready',
      version: info.version,
      releaseNotes: formatReleaseNotes(info.releaseNotes)
    })
  })

  autoUpdater.on('error', (err) => {
    checking = false
    const message = formatUpdateError(err)
    if (lastCheckBackground && !manualCheckPending) {
      console.warn('[DeployHub] background update check failed:', message)
    } else {
      sendState({ phase: 'error', message })
    }
    manualCheckPending = false
  })

  ipcMain.handle('update:getVersion', () => app.getVersion())

  ipcMain.handle('update:check', async () => runCheck())

  ipcMain.handle('update:download', async () => {
    if (!enabled) return { ok: false as const, error: 'Auto-update is not available in this build.' }
    try {
      await autoUpdater.downloadUpdate()
      return { ok: true as const }
    } catch (err) {
      const message = formatUpdateError(err)
      sendState({ phase: 'error', message })
      return { ok: false as const, error: message }
    }
  })

  ipcMain.handle('update:install', () => {
    if (!enabled) return
    autoUpdater.quitAndInstall(false, true)
  })

  scheduleStartupCheck()
}

export function requestUpdateCheckFromMenu(): void {
  if (!enabled) {
    const options = {
      type: 'info' as const,
      title: 'DeployHub',
      message: 'Updates unavailable',
      detail:
        'This build was not configured for automatic updates (missing update token at build time).'
    }
    const parent = getWin()
    if (parent) void dialog.showMessageBox(parent, options)
    else void dialog.showMessageBox(options)
    return
  }
  manualCheckPending = true
  void runCheck()
}