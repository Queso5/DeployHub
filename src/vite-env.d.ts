import type { DeployHubApi } from '../electron/preload'

declare global {
  interface Window {
    deployHub: DeployHubApi
  }
}

export {}