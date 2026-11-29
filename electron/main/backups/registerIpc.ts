import { ipcMain, dialog, shell, type BrowserWindow } from 'electron'
import type { AppSettings } from '@shared/models'
import { loadSettingsFromDisk, saveSettingsToDisk } from '@shared/settingsStore'
import { ensureDeployHubBackupsDir } from './picker'
import { listBackupsForTarget } from './listBackups'
import { resolveBackupVersionDir } from './paths'
import { projectSlug, targetSlug } from './slugs'
import { backupsListRequestSchema, backupsOpenFolderRequestSchema, parseBackupKeep } from './ipcSchemas'
import { effectiveProjectName } from '@shared/models'
import { findEnvironment, resolveEnvBackupSegment } from '@shared/projectEnvironments'

type SlugResolver = (
  projectId: string,
  environmentId: string,
  targetId: string
) => { projectSlug: string; envSegment: string; targetSlug: string; error?: string }

export function registerBackupIpcHandlers(
  getWindow: () => BrowserWindow | null,
  resolveSlugs: SlugResolver
): void {
  ipcMain.handle('settings:pickBackupRoot', async () => {
    const win = getWindow()
    if (!win) return { ok: false as const, error: 'Application window is not available.' }
    const r = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory']
    })
    if (r.canceled || !r.filePaths[0]) return { ok: false as const, error: 'Cancelled.' }
    const ensured = ensureDeployHubBackupsDir(r.filePaths[0])
    if (!ensured.ok) return ensured
    const settings = loadSettingsFromDisk()
    settings.backupRoot = ensured.backupRoot
    saveSettingsToDisk(settings)
    return { ok: true as const, backupRoot: ensured.backupRoot }
  })

  ipcMain.handle('backups:openRoot', async () => {
    const settings = loadSettingsFromDisk()
    const root = settings.backupRoot?.trim()
    if (!root) return { ok: false as const, error: 'Backups folder is not configured.' }
    const err = await shell.openPath(root)
    if (err) return { ok: false as const, error: err }
    return { ok: true as const }
  })

  ipcMain.handle('backups:list', (_e, raw: unknown) => {
    const req = backupsListRequestSchema.parse(raw)
    const settings = loadSettingsFromDisk()
    const root = settings.backupRoot?.trim()
    if (!root) return []
    const slugs = resolveSlugs(req.projectId, req.environmentId, req.targetId)
    if (slugs.error) return []
    return listBackupsForTarget(root, slugs.projectSlug, slugs.envSegment, slugs.targetSlug)
  })

  ipcMain.handle('backups:openFolder', (_e, raw: unknown) => {
    const req = backupsOpenFolderRequestSchema.parse(raw)
    const settings = loadSettingsFromDisk()
    const root = settings.backupRoot?.trim()
    if (!root) return { ok: false as const, error: 'Backups folder is not configured.' }
    const slugs = resolveSlugs(req.projectId, req.environmentId, req.targetId)
    if (slugs.error) return { ok: false as const, error: slugs.error }
    const dir = resolveBackupVersionDir(root, slugs.projectSlug, slugs.envSegment, slugs.targetSlug, req.backupId)
    const err = shell.openPath(dir)
    if (err) return { ok: false as const, error: err }
    return { ok: true as const }
  })
}

export function resolveProjectAndTargetSlugs(
  settings: AppSettings,
  projectId: string,
  environmentId: string,
  targetId: string
): { projectSlug: string; envSegment: string; targetSlug: string; error?: string } {
  const project = settings.projects.find((p) => p.id === projectId)
  if (!project) return { projectSlug: '', envSegment: '', targetSlug: '', error: 'Unknown project.' }
  const pSlug = projectSlug(project.id, effectiveProjectName(project))
  const env = findEnvironment(project, environmentId) ?? project.environments?.[0]
  const eSegment = env ? resolveEnvBackupSegment(env) : environmentId.slice(0, 8) || 'default'
  const tSlug = targetSlug(targetId, targetId)
  return { projectSlug: pSlug, envSegment: eSegment, targetSlug: tSlug }
}

export function mergeBackupSettingsFromDisk(incoming: AppSettings, existing: AppSettings): AppSettings {
  const keep = parseBackupKeep(incoming.backupKeep ?? existing.backupKeep ?? 3)
  const root = incoming.backupRoot?.trim() || existing.backupRoot
  return { ...incoming, backupRoot: root, backupKeep: keep }
}