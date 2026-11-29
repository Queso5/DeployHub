import { BrowserWindow, app } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'

/** Matches rocket-splash.svg: 0.2s delay + 2.6s launch animation (+ small buffer). */
const SPLASH_ANIMATION_MS = 2900
const SPLASH_WIDTH = 420
const SPLASH_HEIGHT = 440

let splashWindow: BrowserWindow | null = null
let splashOpenedAt = 0

function resourcesDir(): string {
  return app.isPackaged ?
      join(process.resourcesPath, 'resources')
    : join(app.getAppPath(), 'resources')
}

export function showSplashWindow(): void {
  if (splashWindow && !splashWindow.isDestroyed()) return

  const splashHtml = join(resourcesDir(), 'splash.html')
  if (!existsSync(splashHtml)) {
    console.warn('[DeployHub] splash.html missing; skipping splash screen.')
    return
  }

  const icon = join(resourcesDir(), 'app-icon.png')

  splashWindow = new BrowserWindow({
    width: SPLASH_WIDTH,
    height: SPLASH_HEIGHT,
    frame: false,
    resizable: false,
    center: true,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#1a1b1e',
    ...(existsSync(icon) ? { icon } : {}),
    webPreferences: {
      contextIsolation: true,
      sandbox: true
    }
  })

  splashOpenedAt = Date.now()
  splashWindow.loadFile(splashHtml)
  splashWindow.once('ready-to-show', () => {
    splashWindow?.show()
  })
}

function destroySplashWindow(): void {
  const win = splashWindow
  if (!win || win.isDestroyed()) {
    splashWindow = null
    return
  }
  win.destroy()
  if (splashWindow === win) splashWindow = null
}

function splashIsActive(): boolean {
  return splashOpenedAt > 0 && splashWindow != null && !splashWindow.isDestroyed()
}

function afterSplashAnimation(reveal: () => void): void {
  if (!splashIsActive()) {
    destroySplashWindow()
    reveal()
    return
  }
  const elapsed = Date.now() - splashOpenedAt
  const wait = Math.max(0, SPLASH_ANIMATION_MS - elapsed)
  setTimeout(() => {
    destroySplashWindow()
    reveal()
  }, wait)
}

export function attachSplashGatedMainReveal(main: BrowserWindow, reveal: () => void): void {
  const finish = (): void => {
    afterSplashAnimation(reveal)
  }
  main.once('ready-to-show', finish)
  main.webContents.once('did-fail-load', () => {
    destroySplashWindow()
    reveal()
  })
}