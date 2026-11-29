import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  type IpcMainInvokeEvent,
  safeStorage,
  nativeTheme,
  Menu
} from 'electron'
import type { MenuItemConstructorOptions, WebContents } from 'electron'
import { dirname, join, resolve } from 'path'
import { existsSync, mkdirSync, readdirSync } from 'fs'
import { readFile, writeFile } from 'fs/promises'
import type { AppSettings, SavedProject, DeployConfig } from '@shared/models'
import { parseDeployConfigJson } from '@shared/models'
import { loadSettingsFromDisk, saveSettingsToDisk, settingsFilePath } from '@shared/settingsStore'
import { formatFingerprintOpenSsh } from '@shared/hostKey'
import { getBranches, isDirty, checkoutAndPull } from '@shared/gitService'
import { killActiveDeployChildProcess } from '@shared/processRunner'
import {
  downloadAndInstallNode,
  listInstalledVersions,
  detectSystemNodeVersion,
  ensureNodeForBuild
} from '@shared/nodeRuntime'
import { describeSelection } from '@shared/nodeLabels'
import { DeployEngine } from '@shared/deployEngine'
import { deployFailedStageFromError } from '@shared/deployStage'
import { listCandidateFolders, suggestIsFrontend } from '@shared/projectFolderAnalyzer'
import { generateDeployConfig, type FolderDeploySelection } from '@shared/deployConfigGenerator'
import { effectiveProjectName } from '@shared/models'
import { registerSshIpcHandlers, sanitizeSshKeysForRenderer } from './sshIpc'
import { attachZoomShortcuts } from './zoomShortcuts'
import { installAppMenu, openSettingsJsonInEditor } from './appMenu'
import { resolveProjectKeyPath, resolveProjectPassphrase } from '@shared/projectKeys'
import {
  notifyDeployFailure,
  notifyDeploySuccess,
  setNativeNotificationIcon,
  type DeployStageLabel
} from './nativeNotify'
import {
  formatDeployEmailLogLine,
  sendDeploySuccessNotification,
  type DeploySuccessEmailPayload
} from '@shared/deploySuccessEmail'
import {
  appendDeployHistory,
  listDeployHistory,
  newDeployHistoryId,
  type DeployHistoryEntry
} from '@shared/deployHistory'
import {
  mergeBackupSettingsFromDisk,
  registerBackupIpcHandlers,
  resolveProjectAndTargetSlugs
} from './backups/registerIpc'
import { buildDeployRunServices } from './buildDeployRunServices'
import { effectiveBackupEnabled } from '@shared/deployBackupConfig'
import {
  displayNameFromConfigFile,
  findEnvironment,
  isDeployConfigCandidate,
  requireEnvironment,
  resolveEnvUser
} from '@shared/projectEnvironments'
import { relativeConfigPathInProject, resolveConfigPathInProject } from './envConfigPaths'
import { initAutoUpdate } from './autoUpdate'
import { attachSplashGatedMainReveal, dismissSplashWindow, showSplashWindow } from './splash'

let mainWindow: BrowserWindow | null = null
let launchSplashShown = false

function dialogParentFromInvoke(event: IpcMainInvokeEvent): BrowserWindow | undefined {
  const fromSender = BrowserWindow.fromWebContents(event.sender)
  if (fromSender && !fromSender.isDestroyed()) return fromSender
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow
  return undefined
}
let logAbort: AbortController | null = null
let deployRunAbort: AbortController | null = null
let deployRunBusy = false
let logsStreamBusy = false

function startBackgroundLogs(engine: DeployEngine): void {
  if (logsStreamBusy) return
  logAbort = new AbortController()
  logsStreamBusy = true
  const abort = logAbort
  void engine
    .streamLogs(abort.signal)
    .catch(() => {})
    .finally(() => {
      if (logAbort === abort) logAbort = null
      logsStreamBusy = false
    })
}

const TITLE_BAR_HEIGHT_SCALE = 0.75
const TITLE_BAR_HEIGHT_MIN = 28
const TITLE_BAR_BASE_PX = 32

function measureTitleBarEnvHeight(webContents: WebContents): Promise<number> {
  return webContents.executeJavaScript(
    `(function () {
      var el = document.createElement('div');
      el.style.cssText =
        'position:fixed;left:-9999px;top:0;width:1px;height:env(titlebar-area-height, ${TITLE_BAR_BASE_PX}px);pointer-events:none;';
      document.documentElement.appendChild(el);
      var h = el.getBoundingClientRect().height;
      el.remove();
      return h;
    })()`,
    true
  ) as Promise<number>
}

async function applyScaledTitleBarOverlay(win: BrowserWindow): Promise<void> {
  const measured = await measureTitleBarEnvHeight(win.webContents)
  const height = Math.max(TITLE_BAR_HEIGHT_MIN, Math.round(measured * TITLE_BAR_HEIGHT_SCALE))
  win.setTitleBarOverlay({
    color: '#24292e',
    symbolColor: '#e6edf3',
    height
  })
  await win.webContents.executeJavaScript(
    `document.documentElement.style.setProperty('--size-titlebar-row', '${height}px')`,
    true
  )
}

async function applyDarwinTitleBarHeight(win: BrowserWindow): Promise<void> {
  const height = Math.max(TITLE_BAR_HEIGHT_MIN, Math.round(TITLE_BAR_BASE_PX * TITLE_BAR_HEIGHT_SCALE))
  await win.webContents.executeJavaScript(
    `document.documentElement.style.setProperty('--size-titlebar-row', '${height}px')`,
    true
  )
}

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
  const smtp = base.smtp
    ? {
        ...base.smtp,
        protectedPassword: base.smtp.protectedPassword ? '***' : null
      }
    : undefined
  return {
    ...base,
    projects: base.projects.map((p) => ({
      ...p,
      protectedPassphrase: p.protectedPassphrase ? '***' : null
    })),
    protectedPassphrase: base.protectedPassphrase ? '***' : null,
    smtp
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

  let smtp = incoming.smtp
  if (smtp) {
    const prevSmtp = existing.smtp
    let protectedPassword = prevSmtp?.protectedPassword ?? null
    const pwd = smtp.protectedPassword
    if (pwd && pwd !== '***') {
      protectedPassword = protectPassphrase(pwd)
    }
    smtp = { ...smtp, protectedPassword }
  }

  return mergeBackupSettingsFromDisk({ ...incoming, projects, smtp }, existing)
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
  const platform = process.platform
  const useTitleBarOverlay = platform === 'win32' || platform === 'linux'
  const useHiddenInsetTitleBar = platform === 'darwin'

  mainWindow = new BrowserWindow({
    width: 1100,
    height: 820,
    minWidth: 900,
    minHeight: 640,
    title: 'DeployHub',
    ...(existsSync(windowIcon) ? { icon: windowIcon } : {}),
    show: false,
    backgroundColor: '#1a1b1e',
    ...(useHiddenInsetTitleBar
      ? {
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 12, y: 6 }
        }
      : useTitleBarOverlay
        ? {
            titleBarStyle: 'hidden',
            titleBarOverlay: {
              color: '#24292e',
              symbolColor: '#e6edf3'
            },
            autoHideMenuBar: true
          }
        : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false
    }
  })

  mainWindow.webContents.on('dom-ready', () => {
    void mainWindow?.webContents.executeJavaScript(
      `document.documentElement.classList.add('platform-${platform}')`,
      true
    )
  })

  attachSplashGatedMainReveal(mainWindow, () => {
    const win = mainWindow
    if (!win) return
    win.show()
    win.focus()
    void (async () => {
      try {
        if (useTitleBarOverlay) {
          await applyScaledTitleBarOverlay(win)
        } else if (useHiddenInsetTitleBar) {
          await applyDarwinTitleBarHeight(win)
        }
      } catch (err) {
        console.error('[DeployHub] title bar overlay setup failed:', err)
      }
    })()
  })

  attachRendererContextMenu(mainWindow.webContents)
  attachZoomShortcuts(mainWindow.webContents)
  if (useTitleBarOverlay || useHiddenInsetTitleBar) {
    mainWindow.webContents.on('zoom-changed', () => {
      const win = mainWindow
      if (!win) return
      if (useTitleBarOverlay) void applyScaledTitleBarOverlay(win)
      else void applyDarwinTitleBarHeight(win)
    })
  }

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

}

function focusMainWindow(): void {
  if (!mainWindow) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    dismissSplashWindow()
    focusMainWindow()
  })

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.deployhub.app')
    }
    setNativeNotificationIcon(resourcePath('app-icon.png'))
    nativeTheme.themeSource = 'dark'
    installAppMenu()
    registerSshIpcHandlers(() => mainWindow, protectPassphrase, unprotectPassphrase)
    registerBackupIpcHandlers(
      () => mainWindow,
      (projectId, environmentId, targetId) => resolveProjectAndTargetSlugs(loadSettingsFromDisk(), projectId, environmentId, targetId)
    )
    if (!launchSplashShown) {
      showSplashWindow()
      launchSplashShown = true
    }
    createWindow()
    initAutoUpdate(() => mainWindow, { isDeployBusy: () => deployRunBusy })
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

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

ipcMain.handle('settings:filePath', () => settingsFilePath())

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
    await writeFile(r.filePath, content, 'utf8')
    return r.filePath
  }
)

ipcMain.handle('git:branches', async (_e, { projectPath }: { projectPath: string }) =>
  getBranches(projectPath)
)

ipcMain.handle('git:dirty', async (_e, { projectPath }: { projectPath: string }) =>
  isDirty(projectPath)
)

ipcMain.handle(
  'deploy:configExists',
  async (_e, { projectPath, configRelPath }: { projectPath: string; configRelPath?: string }) => {
    try {
      const cfgPath = configRelPath
        ? join(projectPath, configRelPath)
        : join(projectPath, 'deploy.config.json')
      const text = await readFile(cfgPath, 'utf8')
      const cfg = parseDeployConfigJson(text)
      if (!cfg.host) throw new Error('deploy.config.json is empty.')
      return {
        ok: true,
        config: cfg,
        summary: `${cfg.frontends.length} frontend(s), ${cfg.backends.length} backend(s) → ${cfg.host}`
      }
    } catch (ex) {
      const err = ex as NodeJS.ErrnoException
      if (err.code === 'ENOENT') return { ok: false, error: 'No deploy.config.json' }
      return { ok: false, error: (ex as Error).message }
    }
  }
)

ipcMain.handle('node:listVersions', () => ({
  versions: listInstalledVersions(),
  pathVersion: detectSystemNodeVersion()
}))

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

ipcMain.handle('config:template', async () => {
  const path = resourcePath('deploy.config.example.json')
  try {
    return await readFile(path, 'utf8')
  } catch (ex) {
    const err = ex as NodeJS.ErrnoException
    if (err.code === 'ENOENT') throw new Error('Template not found')
    throw ex
  }
})

ipcMain.handle(
  'env:copyConfig',
  async (
    _e,
    args: { projectPath: string; sourceRelPath: string; destRelPath: string }
  ) => {
    try {
      const { projectPath, sourceRelPath, destRelPath } = args
      const sourcePath = resolveConfigPathInProject(projectPath, sourceRelPath)
      const text = await readFile(sourcePath, 'utf8')
      const cfg = parseDeployConfigJson(text)
      const { user: _drop, ...rest } = cfg
      void _drop
      const destPath = resolveConfigPathInProject(projectPath, destRelPath)
      mkdirSync(dirname(destPath), { recursive: true })
      await writeFile(destPath, JSON.stringify(rest, null, 2), 'utf8')
      return { ok: true as const }
    } catch (ex) {
      const err = ex as NodeJS.ErrnoException
      if (err.code === 'ENOENT') return { ok: false as const, error: 'Source deploy.config.json not found.' }
      return { ok: false as const, error: (ex as Error).message }
    }
  }
)

ipcMain.handle(
  'env:listConfigCandidates',
  async (_e, args: { projectPath: string; excludeRelPaths?: string[] }) => {
    const { projectPath, excludeRelPaths } = args
    const exclude = new Set((excludeRelPaths ?? []).map((p) => p.replace(/\\/g, '/')))
    try {
      const root = resolve(projectPath.replace(/[/\\]+$/, ''))
      const entries = readdirSync(root, { withFileTypes: true })
      const out: { relPath: string; suggestedName: string }[] = []
      for (const ent of entries) {
        if (!ent.isFile()) continue
        if (!isDeployConfigCandidate(ent.name)) continue
        const relPath = ent.name
        if (exclude.has(relPath)) continue
        out.push({ relPath, suggestedName: displayNameFromConfigFile(relPath) })
      }
      out.sort((a, b) => a.relPath.localeCompare(b.relPath))
      return out
    } catch {
      return []
    }
  }
)

ipcMain.handle(
  'env:writeConfig',
  async (_e, args: { projectPath: string; configRelPath: string; content: string }) => {
    try {
      const destPath = resolveConfigPathInProject(args.projectPath, args.configRelPath)
      parseDeployConfigJson(args.content)
      mkdirSync(dirname(destPath), { recursive: true })
      await writeFile(destPath, args.content, 'utf8')
      return { ok: true as const }
    } catch (ex) {
      return { ok: false as const, error: (ex as Error).message }
    }
  }
)

ipcMain.handle('dialog:openDeployConfig', async (_e, { projectPath }: { projectPath: string }) => {
  const root = projectPath.trim()
  if (!root) return null
  const r = await dialog.showOpenDialog(mainWindow!, {
    defaultPath: root,
    properties: ['openFile'],
    filters: [{ name: 'Deploy config', extensions: ['json'] }]
  })
  if (r.canceled || !r.filePaths[0]) return null
  const rel = relativeConfigPathInProject(root, r.filePaths[0])
  if (!rel || !isDeployConfigCandidate(rel.split('/').pop() ?? rel)) return null
  return rel
})

ipcMain.handle(
  'dialog:pickDeployConfig',
  async (event, { projectPath }: { projectPath?: string }) => {
    const parent = dialogParentFromInvoke(event)
    const root = projectPath?.trim()
    const r = parent
      ? await dialog.showOpenDialog(parent, {
          defaultPath: root || undefined,
          properties: ['openFile'],
          filters: [{ name: 'JSON', extensions: ['json'] }]
        })
      : await dialog.showOpenDialog({
          defaultPath: root || undefined,
          properties: ['openFile'],
          filters: [{ name: 'JSON', extensions: ['json'] }]
        })
    if (r.canceled || !r.filePaths[0]) return null
    const absolutePath = r.filePaths[0]
    try {
      const text = await readFile(absolutePath, 'utf8')
      parseDeployConfigJson(text)
    } catch (ex) {
      return { error: (ex as Error).message }
    }
    const relPath = root ? relativeConfigPathInProject(root, absolutePath) : null
    return { absolutePath, relPath }
  }
)

ipcMain.handle('deploy:configFromFile', async (_e, { filePath }: { filePath: string }) => {
  try {
    const text = await readFile(filePath, 'utf8')
    const cfg = parseDeployConfigJson(text)
    if (!cfg.host) throw new Error('deploy.config.json is empty.')
    return {
      ok: true,
      config: cfg,
      summary: `${cfg.frontends.length} frontend(s), ${cfg.backends.length} backend(s) → ${cfg.host}`
    }
  } catch (ex) {
    return { ok: false, error: (ex as Error).message }
  }
})

ipcMain.handle(
  'env:importConfigFromFile',
  async (
    _e,
    args: { projectPath: string; sourceFilePath: string; destRelPath: string }
  ) => {
    try {
      const text = await readFile(args.sourceFilePath, 'utf8')
      const cfg = parseDeployConfigJson(text)
      const { user: _drop, ...rest } = cfg
      void _drop
      const destPath = resolveConfigPathInProject(args.projectPath, args.destRelPath)
      mkdirSync(dirname(destPath), { recursive: true })
      await writeFile(destPath, JSON.stringify(rest, null, 2), 'utf8')
      return { ok: true as const }
    } catch (ex) {
      return { ok: false as const, error: (ex as Error).message }
    }
  }
)

ipcMain.handle('deploy:stop', () => {
  logAbort?.abort()
  logAbort = null
  deployRunAbort?.abort()
  killActiveDeployChildProcess()
})

ipcMain.handle('history:list', (_e, { projectId }: { projectId: string }) =>
  listDeployHistory(projectId)
)

ipcMain.handle(
  'deploy:run',
  async (
    _e,
    args: {
      project: SavedProject
      config: DeployConfig
      branch: string
      passphrase: string
      environmentId: string
    }
  ) => {
    if (deployRunBusy) return { ok: false, error: 'Deploy already in progress' }
    if (logsStreamBusy) return { ok: false, error: 'Stop live logs before deploying' }
    const settings = loadSettingsFromDisk()
    const fullProject = settings.projects.find((p) => p.id === args.project.id) ?? args.project
    let env: ReturnType<typeof requireEnvironment>
    try {
      env = requireEnvironment(fullProject, args.environmentId)
    } catch (ex) {
      return { ok: false, error: (ex as Error).message }
    }
    deployRunBusy = true
    const runAbort = new AbortController()
    deployRunAbort = runAbort
    const throwIfAborted = (): void => {
      if (runAbort.signal.aborted) throw new Error('Deploy cancelled by user.')
    }
    const displayName = effectiveProjectName(fullProject)
    const envLabel = env ? ` / ${env.name}` : ''
    const startedAt = new Date().toISOString()
    const buildNodeVer =
      fullProject.buildNodeVersion?.trim() || settings.selectedNodeVersion?.trim() || null
    let stage: DeployStageLabel = 'Pre-check'

    const recordHistory = (status: DeployHistoryEntry['status'], error?: string) => {
      appendDeployHistory({
        id: newDeployHistoryId(),
        projectId: fullProject.id,
        startedAt,
        status,
        branch: args.branch,
        host: args.config.host,
        port: args.config.port,
        nodeVersion: buildNodeVer,
        error: error ?? null,
        failedStage: status === 'failed' ? stage : null,
        environmentId: env?.id,
        environmentName: env?.name
      })
    }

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

      let nodeBin: string | null = null
      if (args.config.frontends.length > 0) {
        stage = 'Pre-check'
        throwIfAborted()
        nodeBin = ensureNodeForBuild(buildNodeVer)
      }

      sendLog(`=== Deploy started (${displayName}${envLabel}) ${new Date().toLocaleTimeString()} ===`)
      const pathNodeVer = detectSystemNodeVersion()
      sendLog(`Node.js: ${describeSelection(buildNodeVer, pathNodeVer)}`)

      stage = 'Git sync'
      throwIfAborted()
      await checkoutAndPull(fullProject.projectPath, args.branch, sendLog, runAbort.signal)
      throwIfAborted()

      const sshUser = resolveEnvUser(fullProject, env)
      const conn = {
        keyPath,
        defaultUser: sshUser,
        knownHosts: settings.knownHosts,
        onKnownHostsChanged: (hosts: Record<string, string>) => {
          settings.knownHosts = hosts
          saveSettingsToDisk(settings)
        }
      }

      const deployServices = buildDeployRunServices(() => mainWindow, fullProject, args.config, sendLog, env.id)
      const engine = new DeployEngine(
        fullProject.projectPath,
        args.config,
        conn,
        pass,
        sendLog,
        nodeBin,
        deployServices,
        runAbort.signal
      )

      stage = 'Config validation'
      throwIfAborted()
      engine.validate()

      stage = 'Build'
      throwIfAborted()
      await engine.buildFrontends()

      stage = effectiveBackupEnabled(args.config.backup) ? 'Local backup & upload' : 'Upload & restart'
      throwIfAborted()
      await engine.uploadAndRestart()
      sendLog('=== Deploy finished ✔ ===')
      recordHistory('success')
      notifyDeploySuccess(displayName)
      const emailPayload: DeploySuccessEmailPayload = {
        projectName: displayName,
        branch: args.branch,
        host: args.config.host,
        port: args.config.port,
        startedAt,
        finishedAt: new Date().toISOString(),
        nodeVersion: buildNodeVer,
        pathNodeVersion: pathNodeVer,
        frontendCount: args.config.frontends.length,
        backendCount: args.config.backends.length
      }
      const freshSettings = loadSettingsFromDisk()
      void sendDeploySuccessNotification(
        freshSettings,
        fullProject.id,
        emailPayload,
        unprotectPassphrase
      )
        .then((r) => sendLog(formatDeployEmailLogLine(r)))
        .catch((err) => sendLog(`Email: failed — ${(err as Error).message}`))
      deployRunBusy = false
      startBackgroundLogs(engine)
      return { ok: true }
    } catch (ex) {
      const msg = (ex as Error).message
      const cancelled = msg.includes('cancelled by user')
      const failedFromMsg = deployFailedStageFromError(msg)
      if (failedFromMsg === 'Health check') stage = 'Health check'
      if (failedFromMsg === 'Dependencies') stage = 'Dependencies'
      if (cancelled) {
        sendLog('— Deploy aborted.')
      } else {
        sendLog('✖ ' + msg)
      }
      recordHistory('failed', msg)
      if (!cancelled) notifyDeployFailure(displayName, stage, msg)
      return { ok: false, error: msg }
    } finally {
      deployRunBusy = false
      if (deployRunAbort === runAbort) deployRunAbort = null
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
      environmentId: string
    }
  ) => {
    if (deployRunBusy) return { ok: false, error: 'Deploy in progress' }
    if (logsStreamBusy) return { ok: false, error: 'Live logs already active' }
    try {
      const settings = loadSettingsFromDisk()
      const fullProject = settings.projects.find((p) => p.id === args.project.id) ?? args.project
      const env = requireEnvironment(fullProject, args.environmentId)
      const pass = resolveProjectPassphrase(
        fullProject,
        settings,
        args.passphrase,
        unprotectPassphrase
      )
      const keyPath = resolveProjectKeyPath(fullProject, settings)

      const sshUser = resolveEnvUser(fullProject, env)
      const conn = {
        keyPath,
        defaultUser: sshUser,
        knownHosts: settings.knownHosts,
        onKnownHostsChanged: (hosts: Record<string, string>) => {
          settings.knownHosts = hosts
          saveSettingsToDisk(settings)
        }
      }

      sendLog(`=== Live logs (${effectiveProjectName(fullProject)} / ${env.name}) ===`)
      const engine = new DeployEngine(fullProject.projectPath, args.config, conn, pass, sendLog)
      engine.validate()
      logAbort = new AbortController()
      logsStreamBusy = true
      const abort = logAbort
      try {
        await engine.streamLogs(abort.signal)
        return { ok: true }
      } finally {
        if (logAbort === abort) logAbort = null
        logsStreamBusy = false
      }
    } catch (ex) {
      sendLog('✖ ' + (ex as Error).message)
      return { ok: false, error: (ex as Error).message }
    }
  }
)