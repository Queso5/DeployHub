import { parseDeployBackupConfig, type DeployBackupConfig } from './deployBackupConfig'
import { assertSafeFolderName } from './deployRemoteScripts'

function parseInstallDepsFromConfig(raw: unknown, label: string) {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (raw === 'warn' || raw === 'auto' || raw === 'fail') return raw
  throw new Error(
    `deploy.config.json: backend '${label}' installDeps must be "warn", "auto", or "fail".`
  )
}

function basename(p: string): string {
  const t = p.replace(/[/\\]+$/, '')
  const i = Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\'))
  return i >= 0 ? t.slice(i + 1) : t
}

export type FrontendRemoteLayout = 'nested' | 'flat'

export interface FrontendItem {
  local: string
  /** Absolute server path — app root (see remoteLayout). */
  remotePath: string
  build: string
  distFolder: string
  /** nested (default): swap remotePath/distFolder. flat: swap top-level dist build output into remotePath. */
  remoteLayout?: FrontendRemoteLayout
  /** flat only: names under remotePath that deploy must not replace (e.g. env.js). */
  preserveRemote?: string[]
}

export interface BackendHealthConfig {
  /** When false, skip all post-restart health checks for this backend. */
  enabled?: boolean
  waitSeconds?: number
  httpUrl?: string
  expectStatus?: number
}

export type InstallDepsMode = 'warn' | 'auto' | 'fail'

export interface BackendItem {
  local: string
  /** Absolute server path — backend root (package.json, sourceFolder, etc.). */
  remotePath: string
  pm2: string
  sourceFolder: string
  health?: BackendHealthConfig
  /** warn (default): log only. auto: npm ci/install after file swap. fail: block deploy if deps changed. */
  installDeps?: InstallDepsMode
}

export interface DeployConfig {
  host: string
  port: number
  user?: string
  shellInit?: string
  frontends: FrontendItem[]
  backends: BackendItem[]
  backup?: DeployBackupConfig
}

export type SshKeyAlgorithm = 'ed25519' | 'rsa4096'

export interface SshKeyRecord {
  id: string
  name: string
  algorithm: SshKeyAlgorithm
  privateKeyPath: string
  publicKeyPath: string
  comment?: string
  protectedPassphrase?: string | null
  createdAt: string
  lastTestAt?: string | null
  lastTestStatus?: string | null
  lastTestHost?: string | null
}

export interface SavedProject {
  id: string
  displayName: string
  projectPath: string
  keyPath: string
  /** When set, deploy uses this managed key's privateKeyPath (keyPath remains for display/legacy). */
  sshKeyId?: string | null
  defaultUser: string
  protectedPassphrase?: string | null
}

export interface AppSettings {
  projects: SavedProject[]
  sshKeys?: SshKeyRecord[]
  knownHosts: Record<string, string>
  selectedNodeVersion?: string | null
  keyPath?: string | null
  defaultUser?: string | null
  protectedPassphrase?: string | null
  lastProject?: string | null
  /** Absolute path to DeployHub-Backups (main process only; set via folder picker). */
  backupRoot?: string | null
  /** Local versions to keep per project+target (1–20, default 3). */
  backupKeep?: number
  /** Projects where the user chose Keep on legacy *.old server cleanup. */
  legacyOldCleanupDeclinedProjectIds?: string[]
}

function stripJsonComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
}

function parseFrontendRemoteLayout(raw: unknown, label: string): FrontendRemoteLayout | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (raw === 'nested' || raw === 'flat') return raw
  throw new Error(`deploy.config.json: frontend '${label}' remoteLayout must be "nested" or "flat".`)
}

function parsePreserveRemote(raw: unknown, label: string): string[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) {
    throw new Error(`deploy.config.json: frontend '${label}' preserveRemote must be an array of names.`)
  }
  const out: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string' || !entry.trim()) {
      throw new Error(`deploy.config.json: frontend '${label}' preserveRemote entries must be non-empty strings.`)
    }
    const name = entry.trim()
    assertSafeFolderName(name, 'preserveRemote', label)
    out.push(name)
  }
  return [...new Set(out)]
}

export function parseDeployConfigJson(text: string): DeployConfig {
  const stripped = stripJsonComments(text)
  const raw = JSON.parse(stripped) as Partial<DeployConfig>
  return {
    host: raw.host ?? '',
    port: raw.port ?? 22,
    user: raw.user,
    shellInit: raw.shellInit,
    frontends: (raw.frontends ?? []).map((f) => ({
      local: f.local ?? '',
      remotePath: f.remotePath?.trim() ?? '',
      build: f.build ?? 'npm run build',
      distFolder: f.distFolder ?? 'dist',
      remoteLayout: parseFrontendRemoteLayout(
        (f as { remoteLayout?: unknown }).remoteLayout,
        f.local ?? 'unknown'
      ),
      preserveRemote: parsePreserveRemote(
        (f as { preserveRemote?: unknown }).preserveRemote,
        f.local ?? 'unknown'
      )
    })),
    backup: raw.backup !== undefined ? parseDeployBackupConfig(raw.backup) : undefined,
    backends: (raw.backends ?? []).map((b) => ({
      local: b.local ?? '',
      remotePath: b.remotePath?.trim() ?? '',
      pm2: b.pm2 ?? '',
      sourceFolder: b.sourceFolder ?? 'src',
      health: b.health
        ? {
            enabled: b.health.enabled,
            waitSeconds: b.health.waitSeconds,
            httpUrl: b.health.httpUrl,
            expectStatus: b.health.expectStatus
          }
        : undefined,
      installDeps: parseInstallDepsFromConfig((b as { installDeps?: unknown }).installDeps, b.local ?? 'unknown')
    }))
  }
}

export function effectiveProjectName(project: SavedProject): string {
  if (project.displayName?.trim()) return project.displayName.trim()
  if (!project.projectPath?.trim()) return 'Untitled project'
  const p = project.projectPath.replace(/[/\\]+$/, '')
  return basename(p) || 'Untitled project'
}

export function migrateLegacyIfNeeded(settings: AppSettings): boolean {
  if (settings.projects?.length) return false
  const hasLegacy = !!(settings.keyPath?.trim() || settings.lastProject?.trim())
  if (!hasLegacy) return false

  settings.projects = settings.projects ?? []
  const last = settings.lastProject ?? ''
  settings.projects.push({
    id: cryptoRandomId(),
    displayName: last.trim()
      ? basename(last.replace(/[/\\]+$/, ''))
      : 'Default',
    projectPath: last,
    keyPath: settings.keyPath ?? '',
    defaultUser: settings.defaultUser?.trim() || '',
    protectedPassphrase: settings.protectedPassphrase
  })

  settings.keyPath = null
  settings.defaultUser = null
  settings.protectedPassphrase = null
  settings.lastProject = null
  return true
}

export function newProject(): SavedProject {
  return {
    id: cryptoRandomId(),
    displayName: '',
    projectPath: '',
    keyPath: '',
    defaultUser: '',
    protectedPassphrase: null
  }
}

function cryptoRandomId(): string {
  return crypto.randomUUID().replace(/-/g, '')
}