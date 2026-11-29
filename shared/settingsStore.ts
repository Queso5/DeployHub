import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import type { AppSettings } from './types'
import { migrateLegacyIfNeeded, migrateProjectEnvironments } from './types'

export function settingsFilePath(): string {
  const base =
    process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  return join(base, 'DeployHub', 'settings.json')
}

export function loadSettingsFromDisk(): AppSettings {
  try {
    const path = settingsFilePath()
    if (existsSync(path)) {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as AppSettings
      const settings: AppSettings = {
        projects: raw.projects ?? [],
        sshKeys: raw.sshKeys ?? [],
        knownHosts: raw.knownHosts ?? {},
        selectedNodeVersion: raw.selectedNodeVersion ?? null,
        keyPath: raw.keyPath,
        defaultUser: raw.defaultUser,
        protectedPassphrase: raw.protectedPassphrase,
        lastProject: raw.lastProject,
        backupRoot: raw.backupRoot ?? null,
        backupKeep: raw.backupKeep,
        legacyOldCleanupDeclinedProjectIds: raw.legacyOldCleanupDeclinedProjectIds ?? [],
        smtp: raw.smtp
      }
      let migrated = migrateLegacyIfNeeded(settings)
      if (migrateGlobalNodeToProjects(settings)) migrated = true
      if (migrateProjectEnvironments(settings)) migrated = true
      if (migrated) saveSettingsToDisk(settings)
      return settings
    }
  } catch {
    /* corrupt */
  }
  return { projects: [], sshKeys: [], knownHosts: {} }
}

function migrateGlobalNodeToProjects(settings: AppSettings): boolean {
  const global = settings.selectedNodeVersion?.trim()
  if (!global) return false
  let changed = false
  for (const p of settings.projects) {
    if (p.buildNodeVersion === undefined) {
      p.buildNodeVersion = global
      changed = true
    }
  }
  return changed
}

export function saveSettingsToDisk(settings: AppSettings): void {
  const path = settingsFilePath()
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify(settings, null, 2), 'utf8')
}