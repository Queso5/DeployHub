import type { DeployConfig, FrontendItem, BackendItem } from './types'

export interface FolderDeploySelection {
  folderName: string
  included: boolean
  isFrontend: boolean
}

/** Placeholder app root on the server; each item uses `{root}/{folderName}` until you edit paths. */
const DEFAULT_REMOTE_APP_ROOT = '/var/www/your-app'

function remotePathForFolder(folderName: string): string {
  const base = DEFAULT_REMOTE_APP_ROOT.replace(/\/+$/, '')
  const leaf = folderName.replace(/^[/\\]+/, '').trim()
  return `${base}/${leaf}`
}

export function generateDeployConfig(selections: FolderDeploySelection[]): string {
  const cfg: DeployConfig = {
    host: 'YOUR.DROPLET.IP',
    port: 22,
    frontends: [],
    backends: []
  }

  for (const item of selections.filter((s) => s.included)) {
    if (item.isFrontend) {
      const fe: FrontendItem = {
        local: item.folderName,
        remotePath: remotePathForFolder(item.folderName),
        build: 'npm run build',
        distFolder: 'dist'
      }
      cfg.frontends.push(fe)
    } else {
      const be: BackendItem = {
        local: item.folderName,
        remotePath: remotePathForFolder(item.folderName),
        pm2: 'YOUR-PM2-APP-NAME',
        sourceFolder: 'src'
      }
      cfg.backends.push(be)
    }
  }

  return JSON.stringify(cfg, null, 2)
}