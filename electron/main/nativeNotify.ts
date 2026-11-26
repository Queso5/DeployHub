import { Notification } from 'electron'
import { existsSync } from 'fs'

export type DeployStageLabel =
  | 'Pre-check'
  | 'Git sync'
  | 'Config validation'
  | 'Build'
  | 'Local backup & upload'
  | 'Upload & restart'
  | 'Health check'
  | 'Dependencies'

let iconPath: string | undefined

export function setNativeNotificationIcon(path: string): void {
  if (existsSync(path)) iconPath = path
}

function showNativeNotification(title: string, body: string, urgent: boolean): void {
  if (!Notification.isSupported()) return
  const n = new Notification({
    title,
    body,
    ...(iconPath ? { icon: iconPath } : {}),
    silent: false,
    urgency: urgent ? 'critical' : 'normal'
  })
  n.show()
}

function trimError(error: string, max = 200): string {
  const oneLine = error.replace(/\s+/g, ' ').trim()
  if (oneLine.length <= max) return oneLine
  return oneLine.slice(0, max - 1) + '…'
}

export function notifyDeploySuccess(projectDisplayName: string): void {
  const name = projectDisplayName.trim() || 'Project'
  showNativeNotification(name, 'Deployment completed successfully.', false)
}

export function notifyDeployFailure(
  projectDisplayName: string,
  stage: DeployStageLabel,
  error: string
): void {
  const name = projectDisplayName.trim() || 'Project'
  const detail = trimError(error)
  const body = detail
    ? `Failed at ${stage}: ${detail}`
    : `Failed at ${stage}.`
  showNativeNotification(name, body, true)
}