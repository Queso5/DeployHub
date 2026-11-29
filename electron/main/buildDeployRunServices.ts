import { dialog, type BrowserWindow } from 'electron'
import { ensureDeployHubBackupsDir, validateExistingBackupRoot } from './backups/picker'
import { projectSlug, targetSlug } from './backups/slugs'
import { pruneBackupsIo } from './backups/pruneIo'
import { listBackupsForTarget } from './backups/listBackups'
import { effectiveProjectName, type DeployConfig, type SavedProject } from '@shared/models'
import { effectiveBackupEnabled, effectiveBackupKeep } from '@shared/deployBackupConfig'
import type { DeployRunServices } from '@shared/deployRunServices'
import { createDeployRunTargetBackup } from './deployRunBackup'
import { promptBackupFailure, promptLegacyCleanup } from './deployPrompts'
import { loadSettingsFromDisk, saveSettingsToDisk } from '@shared/settingsStore'
import { resolveProjectAndTargetSlugs } from './backups/registerIpc'
import { findEnvironment, resolveEnvBackupSegment } from '@shared/projectEnvironments'

export function buildDeployRunServices(
  getWindow: () => BrowserWindow | null,
  project: SavedProject,
  config: DeployConfig,
  sendLog: (line: string) => void,
  environmentId: string = ''
): DeployRunServices {
  const settings = loadSettingsFromDisk()
  const displayName = effectiveProjectName(project)
  const env = findEnvironment(project, environmentId) ?? project.environments?.[0]
  const envSegment = env ? resolveEnvBackupSegment(env) : environmentId.slice(0, 8) || 'default'
  const declined = settings.legacyOldCleanupDeclinedProjectIds?.includes(project.id) ?? false
  const backupOn = effectiveBackupEnabled(config.backup)

  const ensureBackupRoot = async (): Promise<string | null> => {
    const fresh = loadSettingsFromDisk()
    const rootSetting = fresh.backupRoot?.trim()
    let root = rootSetting
    if (root) {
      const valid = validateExistingBackupRoot(root)
      if (valid.ok) return valid.backupRoot
    }
    const win = getWindow()
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory']
    })
    if (r.canceled || !r.filePaths[0]) return null
    const ensured = ensureDeployHubBackupsDir(r.filePaths[0])
    if (!ensured.ok) return null
    const s = loadSettingsFromDisk()
    s.backupRoot = ensured.backupRoot
    saveSettingsToDisk(s)
    return ensured.backupRoot
  }

  const base: DeployRunServices = {
    projectId: project.id,
    backupEnabled: backupOn,
    backupKeep: effectiveBackupKeep(config.backup, settings.backupKeep),
    legacyCleanupDeclined: declined,
    ensureBackupRoot: backupOn ? ensureBackupRoot : undefined,
    onBackupFailure: (error, targetLabel) => promptBackupFailure(error, targetLabel),
    onLegacyCleanup: async (offer) => {
      const choice = await promptLegacyCleanup(offer)
      if (choice === 'keep') {
        const s = loadSettingsFromDisk()
        s.legacyOldCleanupDeclinedProjectIds = [...(s.legacyOldCleanupDeclinedProjectIds ?? []), project.id]
        saveSettingsToDisk(s)
      }
      return choice
    },
    latestLocalBackupHint: (targetId) => {
      const s = loadSettingsFromDisk()
      const root = s.backupRoot?.trim()
      if (!root) return null
      const slugs = resolveProjectAndTargetSlugs(s, project.id, environmentId, targetId)
      if (slugs.error) return null
      const list = listBackupsForTarget(root, slugs.projectSlug, slugs.envSegment, slugs.targetSlug)
      const first = list.find((x) => x.verified)
      return first
        ? `${projectSlug(project.id, displayName)}/${slugs.envSegment}/${targetSlug(targetId, targetId)}/${first.backupId}`
        : null
    }
  }

  if (!backupOn) return base

  return {
    ...base,
    runTargetBackup: async (ssh, exec, ctx) => {
      const root = await ensureBackupRoot()
      if (!root) {
        return { status: 'failed', error: 'No backups folder selected.' }
      }
      const run = createDeployRunTargetBackup({
        backupsRoot: root,
        projectId: project.id,
        projectDisplayName: displayName,
        envSegment,
        host: config.host,
        onWarning: (m) => sendLog(`⚠ ${m}`)
      })
      return run(ssh, exec, ctx)
    },
    pruneTargetBackups: async (targetId, keepId) => {
      const s = loadSettingsFromDisk()
      const root = s.backupRoot?.trim()
      if (!root) return
      const slugs = resolveProjectAndTargetSlugs(s, project.id, environmentId, targetId)
      if (slugs.error) return
      const keep = effectiveBackupKeep(config.backup, s.backupKeep)
      const deleted = await pruneBackupsIo(
        root,
        slugs.projectSlug,
        slugs.envSegment,
        slugs.targetSlug,
        keep,
        keepId,
        project.id,
        targetId
      )
      if (deleted.length) {
        sendLog(`▶ Pruned ${deleted.length} old local backup(s) for ${targetId}: ${deleted.join(', ')}`)
      }
    }
  }
}