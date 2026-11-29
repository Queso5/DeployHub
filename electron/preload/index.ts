import { contextBridge, ipcRenderer } from 'electron'
import type { AppSettings, DeployConfig, SavedProject } from '@shared/types'
import type { FolderDeploySelection } from '@shared/deployConfigGenerator'
import type { DeployLogEvent } from '@shared/ipc'
import type { UpdateStateEvent } from '@shared/updateIpc'
import type { DeployHistoryEntry } from '@shared/deployHistory'

const api = {
  settings: {
    load: (): Promise<AppSettings> => ipcRenderer.invoke('settings:load'),
    save: (s: AppSettings): Promise<void> => ipcRenderer.invoke('settings:save', s),
    filePath: (): Promise<string> => ipcRenderer.invoke('settings:filePath'),
    pickBackupRoot: (): Promise<{ ok: true; backupRoot: string } | { ok: false; error: string }> =>
      ipcRenderer.invoke('settings:pickBackupRoot'),
    openInEditor: (): Promise<void> => ipcRenderer.invoke('settings:openInEditor'),
    knownHosts: () =>
      ipcRenderer.invoke('settings:knownHosts') as Promise<
        { hostId: string; fingerprintRaw: string; fingerprintDisplay: string }[]
      >,
    removeKnownHost: (hostId: string, confirm: boolean) =>
      ipcRenderer.invoke('settings:removeKnownHost', { hostId, confirm })
  },
  safe: {
    encrypt: (plain: string): Promise<string | null> => ipcRenderer.invoke('safe:encrypt', plain),
    decrypt: (stored: string | null | undefined): Promise<string> =>
      ipcRenderer.invoke('safe:decrypt', stored)
  },
  dialog: {
    openFolder: (): Promise<string | null> => ipcRenderer.invoke('dialog:openFolder'),
    openKeyFile: (): Promise<string | null> => ipcRenderer.invoke('dialog:openKeyFile'),
    saveJson: (defaultName: string, content: string): Promise<string | null> =>
      ipcRenderer.invoke('dialog:saveJson', { defaultName, content }),
    openDeployConfig: (projectPath: string): Promise<string | null> =>
      ipcRenderer.invoke('dialog:openDeployConfig', { projectPath }),
    pickDeployConfig: (projectPath?: string) =>
      ipcRenderer.invoke('dialog:pickDeployConfig', { projectPath }) as Promise<
        | { absolutePath: string; relPath: string | null }
        | { error: string }
        | null
      >
  },
  git: {
    branches: (projectPath: string) =>
      ipcRenderer.invoke('git:branches', { projectPath }) as Promise<{ branches: string[]; current: string }>,
    dirty: (projectPath: string) =>
      ipcRenderer.invoke('git:dirty', { projectPath }) as Promise<boolean>
  },
  deploy: {
    configFromFile: (filePath: string) =>
      ipcRenderer.invoke('deploy:configFromFile', { filePath }) as Promise<{
        ok: boolean
        summary?: string
        config?: DeployConfig
        error?: string
      }>,
    configStatus: (projectPath: string, configRelPath?: string) =>
      ipcRenderer.invoke('deploy:configExists', { projectPath, configRelPath }) as Promise<{
        ok: boolean
        summary?: string
        config?: DeployConfig
        error?: string
      }>,
    run: (project: SavedProject, config: DeployConfig, branch: string, passphrase: string, environmentId: string) =>
      ipcRenderer.invoke('deploy:run', { project, config, branch, passphrase, environmentId }),
    logs: (project: SavedProject, config: DeployConfig, passphrase: string, environmentId: string) =>
      ipcRenderer.invoke('deploy:logs', { project, config, passphrase, environmentId }),
    stop: (): Promise<void> => ipcRenderer.invoke('deploy:stop'),
    onLog: (handler: (ev: DeployLogEvent) => void) => {
      const listener = (_: Electron.IpcRendererEvent, ev: DeployLogEvent) => handler(ev)
      ipcRenderer.on('deploy:log', listener)
      return () => {
        ipcRenderer.removeListener('deploy:log', listener)
      }
    }
  },
  node: {
    listVersions: (): Promise<{ versions: string[]; pathVersion: string | null }> =>
      ipcRenderer.invoke('node:listVersions'),
    download: (version: string): Promise<string> => ipcRenderer.invoke('node:download', { version })
  },
  backups: {
    openRoot: (): Promise<{ ok: true } | { ok: false; error: string }> =>
      ipcRenderer.invoke('backups:openRoot'),
    list: (projectId: string, environmentId: string, targetId: string) =>
      ipcRenderer.invoke('backups:list', { projectId, environmentId, targetId }) as Promise<
        import('@shared/backupTypes').BackupListItem[]
      >,
    openFolder: (projectId: string, environmentId: string, targetId: string, backupId: string) =>
      ipcRenderer.invoke('backups:openFolder', { projectId, environmentId, targetId, backupId }) as Promise<
        { ok: true } | { ok: false; error: string }
      >
  },
  history: {
    list: (projectId: string): Promise<DeployHistoryEntry[]> =>
      ipcRenderer.invoke('history:list', { projectId })
  },
  config: {
    analyzeFolders: (projectPath: string) =>
      ipcRenderer.invoke('analyzer:folders', { projectPath }) as Promise<{
        folders: string[]
        suggestions: Record<string, boolean>
      }>,
    generate: (selections: FolderDeploySelection[]): Promise<string> =>
      ipcRenderer.invoke('config:generate', selections),
    template: (): Promise<string> => ipcRenderer.invoke('config:template')
  },
  env: {
    copyConfig: (projectPath: string, sourceRelPath: string, destRelPath: string) =>
      ipcRenderer.invoke('env:copyConfig', { projectPath, sourceRelPath, destRelPath }) as Promise<
        { ok: true } | { ok: false; error: string }
      >,
    listConfigCandidates: (projectPath: string, excludeRelPaths?: string[]) =>
      ipcRenderer.invoke('env:listConfigCandidates', { projectPath, excludeRelPaths }) as Promise<
        { relPath: string; suggestedName: string }[]
      >,
    writeConfig: (projectPath: string, configRelPath: string, content: string) =>
      ipcRenderer.invoke('env:writeConfig', { projectPath, configRelPath, content }) as Promise<
        { ok: true } | { ok: false; error: string }
      >,
    importConfigFromFile: (projectPath: string, sourceFilePath: string, destRelPath: string) =>
      ipcRenderer.invoke('env:importConfigFromFile', { projectPath, sourceFilePath, destRelPath }) as Promise<
        { ok: true } | { ok: false; error: string }
      >
  },
  sshKeys: {
    list: () =>
      ipcRenderer.invoke('sshKeys:list') as Promise<{
        keys: import('@shared/types').SshKeyRecord[]
        storePath: string
      }>,
    generate: (args: {
      name: string
      algorithm: 'ed25519' | 'rsa4096'
      comment?: string
      passphrase?: string
      savePassphrase?: boolean
    }) => ipcRenderer.invoke('sshKeys:generate', args),
    import: (args: {
      name: string
      sourcePath: string
      copyIntoManagedStore: boolean
      passphrase?: string
      savePassphrase?: boolean
    }) => ipcRenderer.invoke('sshKeys:import', args),
    validateImport: (sourcePath: string, passphrase?: string) =>
      ipcRenderer.invoke('sshKeys:validateImport', { sourcePath, passphrase }),
    getDetails: (id: string, tempPassphrase?: string) =>
      ipcRenderer.invoke('sshKeys:getDetails', { id, tempPassphrase }),
    delete: (id: string, confirm: boolean) => ipcRenderer.invoke('sshKeys:delete', { id, confirm }),
    openFolder: (id?: string) => ipcRenderer.invoke('sshKeys:openFolder', { id }),
    savePassphrase: (id: string, passphrase?: string, remove?: boolean) =>
      ipcRenderer.invoke('sshKeys:savePassphrase', { id, passphrase, remove }),
    validatePassphrase: (id: string, passphrase: string) =>
      ipcRenderer.invoke('sshKeys:validatePassphrase', { id, passphrase }),
    openPrivateKeyFile: () => ipcRenderer.invoke('dialog:openPrivateKeyFile') as Promise<string | null>
  },
  update: {
    getVersion: (): Promise<string> => ipcRenderer.invoke('update:getVersion'),
    check: (): Promise<{ ok: true } | { ok: false; error: string }> => ipcRenderer.invoke('update:check'),
    download: (): Promise<{ ok: true } | { ok: false; error: string }> => ipcRenderer.invoke('update:download'),
    install: (): Promise<void> => ipcRenderer.invoke('update:install'),
    onState: (handler: (ev: UpdateStateEvent) => void) => {
      const listener = (_: Electron.IpcRendererEvent, ev: UpdateStateEvent) => handler(ev)
      ipcRenderer.on('update:state', listener)
      return () => {
        ipcRenderer.removeListener('update:state', listener)
      }
    }
  },
  ssh: {
    testConnection: (args: {
      host: string
      port: number
      username: string
      keyPath?: string
      sshKeyId?: string
      passphrase?: string
      trustNewHost?: boolean
    }) => ipcRenderer.invoke('ssh:testConnection', args),
    trustHost: (host: string, port: number, fingerprint: string) =>
      ipcRenderer.invoke('ssh:trustHost', { host, port, fingerprint }),
    replaceTrustedHost: (host: string, port: number, fingerprint: string, confirm: boolean) =>
      ipcRenderer.invoke('ssh:replaceTrustedHost', { host, port, fingerprint, confirm }),
    getHostFingerprint: (host: string, port: number) =>
      ipcRenderer.invoke('ssh:getHostFingerprint', { host, port })
  }
}

contextBridge.exposeInMainWorld('deployHub', api)

export type DeployHubApi = typeof api