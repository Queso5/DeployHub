import type { AppSettings, DeployConfig, SavedProject } from './types'
import type { DeployHistoryEntry } from './deployHistory'
import type { FolderDeploySelection } from './deployConfigGenerator'

import type { BackupListItem } from './backupTypes'

export type IpcChannels = {
  'settings:load': { request: void; response: AppSettings }
  'settings:save': { request: AppSettings; response: void }
  'settings:filePath': { request: void; response: string }
  'settings:pickBackupRoot': {
    request: void
    response: { ok: true; backupRoot: string } | { ok: false; error: string }
  }
  'backups:openRoot': { request: void; response: { ok: true } | { ok: false; error: string } }
  'backups:list': {
    request: { projectId: string; environmentId: string; targetId: string }
    response: BackupListItem[]
  }
  'backups:openFolder': {
    request: { projectId: string; environmentId: string; targetId: string; backupId: string }
    response: { ok: true } | { ok: false; error: string }
  }
  'safe:encrypt': { request: string; response: string | null }
  'safe:decrypt': { request: string | null | undefined; response: string }

  'dialog:openFolder': { request: void; response: string | null }
  'dialog:openKeyFile': { request: void; response: string | null }
  'dialog:saveJson': { request: { defaultName: string; content: string }; response: string | null }

  'git:branches': { request: { projectPath: string }; response: { branches: string[]; current: string } }
  'git:dirty': { request: { projectPath: string }; response: boolean }

  'deploy:configExists': {
    request: { projectPath: string; configRelPath?: string }
    response: { ok: boolean; summary?: string; config?: DeployConfig; error?: string }
  }

  'node:listVersions': {
    request: void
    response: { versions: string[]; pathVersion: string | null }
  }
  'node:download': { request: { version: string }; response: string }

  'deploy:run': {
    request: {
      project: SavedProject
      config: DeployConfig
      branch: string
      passphrase: string
      environmentId: string
    }
    response: { ok: boolean; error?: string }
  }

  'deploy:logs': {
    request: {
      project: SavedProject
      config: DeployConfig
      passphrase: string
      environmentId: string
    }
    response: { ok: boolean; error?: string }
  }

  'deploy:stop': { request: void; response: void }

  'analyzer:folders': {
    request: { projectPath: string }
    response: { folders: string[]; suggestions: Record<string, boolean> }
  }

  'config:generate': {
    request: { selections: FolderDeploySelection[] }
    response: string
  }

  'config:template': { request: void; response: string }

  'env:copyConfig': {
    request: { projectPath: string; sourceRelPath: string; destRelPath: string }
    response: { ok: boolean; error?: string }
  }

  'env:listConfigCandidates': {
    request: { projectPath: string; excludeRelPaths?: string[] }
    response: { relPath: string; suggestedName: string }[]
  }

  'env:writeConfig': {
    request: { projectPath: string; configRelPath: string; content: string }
    response: { ok: boolean; error?: string }
  }

  'dialog:openDeployConfig': {
    request: { projectPath: string }
    response: string | null
  }

  'dialog:pickDeployConfig': {
    request: { projectPath?: string }
    response:
      | { absolutePath: string; relPath: string | null }
      | { error: string }
      | null
  }

  'deploy:configFromFile': {
    request: { filePath: string }
    response: { ok: boolean; summary?: string; config?: DeployConfig; error?: string }
  }

  'env:importConfigFromFile': {
    request: { projectPath: string; sourceFilePath: string; destRelPath: string }
    response: { ok: boolean; error?: string }
  }

  'history:list': {
    request: { projectId: string }
    response: DeployHistoryEntry[]
  }

  'sshKeys:list': { request: void; response: { keys: unknown[]; storePath: string } }
  'sshKeys:generate': {
    request: {
      name: string
      algorithm: 'ed25519' | 'rsa4096'
      comment?: string
      passphrase?: string
      savePassphrase?: boolean
    }
    response: unknown
  }
  'ssh:testConnection': { request: unknown; response: { ok: boolean; result?: unknown; error?: string } }
}

export type DeployLogEvent = { line: string }