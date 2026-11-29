import { randomUUID } from 'crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'

export type DeployHistoryStatus = 'success' | 'failed'

export interface DeployHistoryEntry {
  id: string
  projectId: string
  startedAt: string
  status: DeployHistoryStatus
  branch: string
  host: string
  port: number
  nodeVersion?: string | null
  error?: string | null
  failedStage?: string | null
  environmentId?: string
  environmentName?: string
}

const MAX_ENTRIES = 2000

export function deployHistoryFilePath(): string {
  const base = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  return join(base, 'DeployHub', 'deploy-history.json')
}

function readAllEntries(): DeployHistoryEntry[] {
  const path = deployHistoryFilePath()
  if (!existsSync(path)) return []
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as { entries?: DeployHistoryEntry[] }
    if (!Array.isArray(raw.entries)) return []
    return raw.entries.filter(isValidEntry)
  } catch {
    return []
  }
}

function isValidEntry(e: DeployHistoryEntry): boolean {
  return !!(
    e &&
    typeof e.id === 'string' &&
    typeof e.projectId === 'string' &&
    typeof e.startedAt === 'string' &&
    (e.status === 'success' || e.status === 'failed') &&
    typeof e.branch === 'string' &&
    typeof e.host === 'string'
  )
}

export function listDeployHistory(projectId: string): DeployHistoryEntry[] {
  return readAllEntries()
    .filter((e) => e.projectId === projectId)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

export function appendDeployHistory(entry: DeployHistoryEntry): void {
  const path = deployHistoryFilePath()
  mkdirSync(join(path, '..'), { recursive: true })
  const all = readAllEntries()
  all.unshift(entry)
  const trimmed = all.slice(0, MAX_ENTRIES)
  writeFileSync(path, JSON.stringify({ entries: trimmed }, null, 2), 'utf8')
}

export function newDeployHistoryId(): string {
  return randomUUID().replace(/-/g, '')
}