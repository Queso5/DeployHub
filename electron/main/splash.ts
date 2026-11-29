import { BrowserWindow, app } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'node:url'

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
      sandbox: false
    }
  })

  splashOpenedAt = Date.now()
  splashWindow.loadFile(splashHtml)
  splashWindow.once('ready-to-show', () => {
    splashWindow?.show()
  })
  splashWindow.webContents.once('did-finish-load', () => {
    const svg = join(resourcesDir(), 'rocket-splash.svg')
    if (!existsSync(svg)) return
    const src = pathToFileURL(svg).href
    void splashWindow?.webContents.executeJavaScript(
      `document.querySelector('.splash-art img')?.setAttribute('src', ${JSON.stringify(src)})`,
      true
    )
  })
}

export function dismissSplashWindow(): void {
  destroySplashWindow()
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
  let settled = false

  const finish = (): void => {
    if (settled) return
    if (main.isDestroyed()) return
    settled = true
    afterSplashAnimation(reveal)
  }

  const failOpen = (): void => {
    if (settled) return
    settled = true
    destroySplashWindow()
    reveal()
  }

  main.once('ready-to-show', finish)

  main.webContents.once('did-finish-load', () => {
    if (!main.isVisible() && !main.isDestroyed()) finish()
  })

  main.webContents.once('did-fail-load', failOpen)

  const fallback = setTimeout(() => {
    if (!settled) {
      console.warn('[DeployHub] main window reveal fallback (splash)')
      finish()
    }
  }, 12000)

  main.once('show', () => {
    clearTimeout(fallback)
  })
}