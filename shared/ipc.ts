import type { AppSettings, DeployConfig, SavedProject } from './types'
import type { DeployHistoryEntry } from './deployHistory'
import type { FolderDeploySelection } from './deployConfigGenerator'

import type { BackupListItem } from './backupTypes'

export type IpcChannels = {
  'settings:load': { request: void; response: AppSettings }
  'settings:save': { request: AppSettings; response: void }
  'settings:pickBackupRoot': {
    request: void
    response: { ok: true; backupRoot: string } | { ok: false; error: string }
  }
  'backups:openRoot': { request: void; response: { ok: true } | { ok: false; error: string } }
  'backups:list': {
    request: { projectId: string; targetId: string }
    response: BackupListItem[]
  }
  'backups:openFolder': {
    request: { projectId: string; targetId: string; backupId: string }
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
    request: { projectPath: string }
    response: { ok: boolean; summary?: string; config?: DeployConfig; error?: string }
  }

  'node:listVersions': { request: void; response: string[] }
  'node:download': { request: { version: string }; response: string }

  'deploy:run': {
    request: {
      project: SavedProject
      config: DeployConfig
      branch: string
      passphrase: string
    }
    response: { ok: boolean; error?: string }
  }

  'deploy:logs': {
    request: {
      project: SavedProject
      config: DeployConfig
      passphrase: string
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