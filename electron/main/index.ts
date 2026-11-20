import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  safeStorage,
  nativeTheme,
  Menu
} from 'electron'
import type { MenuItemConstructorOptions, WebContents } from 'electron'
import { join } from 'path'
import { existsSync, readFileSync } from 'fs'
import type { AppSettings, SavedProject, DeployConfig } from '@shared/models'
import { loadSettingsFromDisk, saveSettingsToDisk } from '@shared/settingsStore'
import { formatFingerprintOpenSsh } from '@shared/hostKey'
import { loadDeployConfig } from '@shared/models'
import { getBranches, isDirty, checkoutAndPull } from '@shared/gitService'
import {
  downloadAndInstallNode,
  listInstalledVersions,
  describeSelection,
  getBinDirectory
} from '@shared/nodeRuntime'
import { DeployEngine } from '@shared/deployEngine'
import { listCandidateFolders, suggestIsFrontend } from '@shared/projectFolderAnalyzer'
import { generateDeployConfig, type FolderDeploySelection } from '@shared/deployConfigGenerator'
import { effectiveProjectName } from '@shared/models'
import { registerSshIpcHandlers, sanitizeSshKeysForRenderer } from './sshIpc'
import { installAppMenu, openSettingsJsonInEditor } from './appMenu'
import { resolveProjectKeyPath, resolveProjectPassphrase } from '@shared/projectKeys'
import {
  notifyDeployFailure,
  notifyDeploySuccess,
  setNativeNotificationIcon,
  type DeployStageLabel
} from './nativeNotify'

let mainWindow: BrowserWindow | null = null
let logAbort: AbortController | null = null
let deployBusy = false

function sendLog(line: string): void {
  mainWindow?.webContents.send('deploy:log', { line })
}

function resourcePath(...parts: string[]): string {
  const base = app.isPackaged
    ? join(process.resourcesPath, 'resources')
    : join(app.getAppPath(), 'resources')
  return join(base, ...parts)
}

function protectPassphrase(plain: string): string | null {
  if (!plain) return null
  if (!safeStorage.isEncryptionAvailable()) return plain
  return safeStorage.encryptString(plain).toString('base64')
}

function unprotectPassphrase(stored: string | null | undefined): string {
  if (!stored) return ''
  if (!safeStorage.isEncryptionAvailable()) return stored
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch {
    return ''
  }
}

function sanitizeSettingsForRenderer(settings: AppSettings): AppSettings {
  const base = sanitizeSshKeysForRenderer(settings)
  return {
    ...base,
    projects: base.projects.map((p) => ({
      ...p,
      protectedPassphrase: p.protectedPassphrase ? '***' : null
    })),
    protectedPassphrase: base.protectedPassphrase ? '***' : null
  }
}

function prepareSettingsFromRenderer(incoming: AppSettings, existing: AppSettings): AppSettings {
  const projects: SavedProject[] = incoming.projects.map((p) => {
    const prev = existing.projects.find((x) => x.id === p.id)
    let protectedPassphrase = prev?.protectedPassphrase ?? null
    if (p.protectedPassphrase === '***' || !p.protectedPassphrase) {
      /* keep prev */
    } else {
      protectedPassphrase = protectPassphrase(p.protectedPassphrase)
    }
    return { ...p, protectedPassphrase }
  })
  return { ...incoming, projects }
}

function attachRendererContextMenu(contents: WebContents): void {
  contents.on('context-menu', (_event, params) => {
    const template: MenuItemConstructorOptions[] = []

    if (params.isEditable) {
      template.push(
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll }
      )
    } else if (params.selectionText.trim()) {
      template.push({ role: 'copy', enabled: params.editFlags.canCopy })
    }

    if (!template.length) return

    Menu.buildFromTemplate(template).popup({ window: mainWindow ?? undefined })
  })
}

function createWindow(): void {
  const windowIcon = resourcePath('app-icon.png')
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 820,
    minWidth: 900,
    minHeight: 640,
    title: 'DeployHub',
  ...(existsSync(windowIcon) ? { icon: windowIcon } : {}),
    show: false,
    backgroundColor: '#1a1b1e',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  attachRendererContextMenu(mainWindow.webContents)

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.deployhub.app')
  }
  setNativeNotificationIcon(resourcePath('app-icon.png'))
  nativeTheme.themeSource = 'dark'
  installAppMenu()
  registerSshIpcHandlers(() => mainWindow, protectPassphrase, unprotectPassphrase)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

ipcMain.handle('settings:openInEditor', () => {
  openSettingsJsonInEditor()
})

ipcMain.handle('settings:knownHosts', () => {
  const settings = loadSettingsFromDisk()
  return Object.entries(settings.knownHosts ?? {}).map(([hostId, fingerprintRaw]) => ({
    hostId,
    fingerprintRaw,
    fingerprintDisplay: formatFingerprintOpenSsh(fingerprintRaw)
  }))
})

ipcMain.handle('settings:removeKnownHost', (_e, { hostId, confirm }: { hostId: string; confirm: boolean }) => {
  if (!confirm) throw new Error('Removal requires confirmation.')
  if (!hostId?.trim()) throw new Error('Invalid host.')
  const settings = loadSettingsFromDisk()
  if (!settings.knownHosts?.[hostId]) {
    return { ok: false, error: 'Host not in trusted list.' }
  }
  delete settings.knownHosts[hostId]
  saveSettingsToDisk(settings)
  return { ok: true, hostId }
})

ipcMain.handle('settings:load', () => {
  const s = loadSettingsFromDisk()
  return sanitizeSettingsForRenderer(s)
})

ipcMain.handle('settings:save', (_e, incoming: AppSettings) => {
  const existing = loadSettingsFromDisk()
  const merged = prepareSettingsFromRenderer(incoming, existing)
  saveSettingsToDisk(merged)
})

ipcMain.handle('safe:decrypt', (_e, stored: string | null | undefined) => unprotectPassphrase(stored))

ipcMain.handle('safe:encrypt', (_e, plain: string) => protectPassphrase(plain))

ipcMain.handle('dialog:openFolder', async () => {
  const r = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openDirectory']
  })
  return r.canceled ? null : r.filePaths[0] ?? null
})

ipcMain.handle('dialog:openKeyFile', async () => {
  const r = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openFile'],
    filters: [
      { name: 'SSH Keys', extensions: ['ppk', 'pem', 'key', '*'] }
    ]
  })
  return r.canceled ? null : r.filePaths[0] ?? null
})

ipcMain.handle(
  'dialog:saveJson',
  async (_e, { defaultName, content }: { defaultName: string; content: string }) => {
    const r = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: defaultName,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (r.canceled || !r.filePath) return null
    const { writeFileSync } = await import('fs')
    writeFileSync(r.filePath, content, 'utf8')
    return r.filePath
  }
)

ipcMain.handle('git:branches', async (_e, { projectPath }: { projectPath: string }) =>
  getBranches(projectPath)
)

ipcMain.handle('git:dirty', async (_e, { projectPath }: { projectPath: string }) =>
  isDirty(projectPath)
)

ipcMain.handle('deploy:configExists', (_e, { projectPath }: { projectPath: string }) => {
  try {
    const cfgPath = join(projectPath, 'deploy.config.json')
    if (!existsSync(cfgPath)) return { ok: false, error: 'No deploy.config.json' }
    const cfg = loadDeployConfig(cfgPath)
    return {
      ok: true,
      config: cfg,
      summary: `${cfg.frontends.length} frontend(s), ${cfg.backends.length} backend(s) → ${cfg.host}`
    }
  } catch (ex) {
    return { ok: false, error: (ex as Error).message }
  }
})

ipcMain.handle('node:listVersions', () => listInstalledVersions())

ipcMain.handle('node:download', async (_e, { version }: { version: string }) => {
  const ver = await downloadAndInstallNode(version, sendLog)
  const settings = loadSettingsFromDisk()
  settings.selectedNodeVersion = ver
  saveSettingsToDisk(settings)
  return ver
})

ipcMain.handle(
  'analyzer:folders',
  (_e, { projectPath }: { projectPath: string }) => {
    const folders = listCandidateFolders(projectPath)
    const suggestions: Record<string, boolean> = {}
    for (const f of folders) suggestions[f] = suggestIsFrontend(projectPath, f)
    return { folders, suggestions }
  }
)

ipcMain.handle('config:generate', (_e, selections: FolderDeploySelection[]) =>
  generateDeployConfig(selections)
)

ipcMain.handle('config:template', () => {
  const path = resourcePath('deploy.config.example.json')
  if (!existsSync(path)) throw new Error('Template not found')
  return readFileSync(path, 'utf8')
})

ipcMain.handle('deploy:stop', () => {
  logAbort?.abort()
  logAbort = null
})

ipcMain.handle(
  'deploy:run',
  async (
    _e,
    args: {
      project: SavedProject
      config: DeployConfig
      branch: string
      passphrase: string
    }
  ) => {
    if (deployBusy) return { ok: false, error: 'Deploy already in progress' }
    deployBusy = true
    const settings = loadSettingsFromDisk()
    const fullProject = settings.projects.find((p) => p.id === args.project.id) ?? args.project
    const displayName = effectiveProjectName(fullProject)
    let stage: DeployStageLabel = 'Pre-check'
    try {
      const pass = resolveProjectPassphrase(
        fullProject,
        settings,
        args.passphrase,
        unprotectPassphrase
      )
      const keyPath = resolveProjectKeyPath(fullProject, settings)

      if (await isDirty(fullProject.projectPath)) {
        throw new Error(
          'Deploy blocked: uncommitted changes in the project. Commit or stash before deploying.'
        )
      }

      sendLog(`=== Deploy started (${displayName}) ${new Date().toLocaleTimeString()} ===`)
      sendLog(`Node.js: ${describeSelection(settings.selectedNodeVersion)}`)

      const nodeBin = getBinDirectory(settings.selectedNodeVersion)

      stage = 'Git sync'
      await checkoutAndPull(fullProject.projectPath, args.branch, sendLog)

      const conn = {
        keyPath,
        defaultUser: fullProject.defaultUser?.trim() || 'hrmstest',
        knownHosts: settings.knownHosts,
        onKnownHostsChanged: (hosts: Record<string, string>) => {
          settings.knownHosts = hosts
          saveSettingsToDisk(settings)
        }
      }

      const engine = new DeployEngine(
        fullProject.projectPath,
        args.config,
        conn,
        pass,
        sendLog,
        nodeBin
      )

      stage = 'Config validation'
      engine.validate()

      stage = 'Build'
      await engine.buildFrontends()

      stage = 'Upload & restart'
      await engine.uploadAndRestart()
      sendLog('=== Deploy finished ✔ ===')
      notifyDeploySuccess(displayName)

      logAbort = new AbortController()
      await engine.streamLogs(logAbort.signal).catch(() => {})
      return { ok: true }
    } catch (ex) {
      const msg = (ex as Error).message
      sendLog('✖ ' + msg)
      notifyDeployFailure(displayName, stage, msg)
      return { ok: false, error: msg }
    } finally {
      deployBusy = false
      logAbort = null
    }
  }
)

ipcMain.handle(
  'deploy:logs',
  async (
    _e,
    args: {
      project: SavedProject
      config: DeployConfig
      passphrase: string
    }
  ) => {
    if (deployBusy) return { ok: false, error: 'Busy' }
    deployBusy = true
    try {
      const settings = loadSettingsFromDisk()
      const fullProject = settings.projects.find((p) => p.id === args.project.id) ?? args.project
      const pass = resolveProjectPassphrase(
        fullProject,
        settings,
        args.passphrase,
        unprotectPassphrase
      )
      const keyPath = resolveProjectKeyPath(fullProject, settings)

      const conn = {
        keyPath,
        defaultUser: fullProject.defaultUser?.trim() || 'hrmstest',
        knownHosts: settings.knownHosts,
        onKnownHostsChanged: (hosts: Record<string, string>) => {
          settings.knownHosts = hosts
          saveSettingsToDisk(settings)
        }
      }

      sendLog(`=== Live logs (${effectiveProjectName(fullProject)}) ===`)
      const engine = new DeployEngine(fullProject.projectPath, args.config, conn, pass, sendLog)
      engine.validate()
      logAbort = new AbortController()
      await engine.streamLogs(logAbort.signal)
      return { ok: true }
    } catch (ex) {
      sendLog('✖ ' + (ex as Error).message)
      return { ok: false, error: (ex as Error).message }
    } finally {
      deployBusy = false
      logAbort = null
    }
  }
)