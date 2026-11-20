import type { DeployConfig, FrontendItem, BackendItem } from './types'

export interface FolderDeploySelection {
  folderName: string
  included: boolean
  isFrontend: boolean
}

export function generateDeployConfig(selections: FolderDeploySelection[]): string {
  const cfg: DeployConfig = {
    host: 'YOUR.DROPLET.IP',
    port: 22,
    remoteRoot: '/var/www/your-app',
    frontends: [],
    backends: []
  }

  for (const item of selections.filter((s) => s.included)) {
    if (item.isFrontend) {
      const fe: FrontendItem = {
        local: item.folderName,
        remote: item.folderName,
        build: 'npm run build',
        distFolder: 'dist'
      }
      cfg.frontends.push(fe)
    } else {
      const be: BackendItem = {
        local: item.folderName,
        remote: item.folderName,
        pm2: 'YOUR-PM2-APP-NAME',
        sourceFolder: 'src'
      }
      cfg.backends.push(be)
    }
  }

  return JSON.stringify(cfg, null, 2)
}