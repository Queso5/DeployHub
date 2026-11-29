import {
  buildFinalizeScript,
  buildInstallScript,
  buildRollbackScript,
  DEPLOYHUB_DEPS_STAGING_DIR,
  DEPLOYHUB_PREV_ASIDE,
  ROLLBACK_EXIT_NO_ASIDE,
  type InstallScriptOpts,
  type InstallSwapItem,
  type RollbackPlanItem,
  parseInstallPlan
} from './deploySwapScripts'

export {
  buildFinalizeScript,
  buildInstallScript,
  buildRollbackScript,
  DEPLOYHUB_DEPS_STAGING_DIR,
  DEPLOYHUB_PREV_ASIDE,
  ROLLBACK_EXIT_NO_ASIDE,
  parseInstallPlan,
  type InstallScriptOpts,
  type RollbackPlanItem
}

export function quoteShellSingle(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'"
}

/** @deprecated No longer written; legacy servers may still have this file. */
export const DEPLOYHUB_SWAP_MARKER = '.deployhub-last-swap'

function quoteBashLc(command: string, shellInit?: string): string {
  const body = shellInit?.trim() ? `${shellInit.trim()}; ${command}` : command
  return '"' + body.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
}

export const BACKEND_RESTORE_EXIT_NO_PREVIOUS = ROLLBACK_EXIT_NO_ASIDE

export type FrontendInstallScriptOpts = {
  target: string
  tmpArchive: string
  items: readonly InstallSwapItem[]
  archiveDirs: readonly string[]
  archiveFiles: readonly string[]
}

export type BackendInstallScriptOpts = {
  target: string
  sourceFolder: string
  rootFiles: readonly string[]
  tmpArchive: string
  installDepsAuto?: boolean
  hasLockFile?: boolean
  depsUnchanged?: boolean
  npmShellInit?: string
}

export function buildFrontendInstallScript(opts: FrontendInstallScriptOpts): string {
  return buildInstallScript({
    target: opts.target,
    tmpArchive: opts.tmpArchive,
    items: [...opts.items],
    archiveDirs: [...opts.archiveDirs],
    archiveFiles: [...opts.archiveFiles]
  })
}

export function buildBackendInstallScript(opts: BackendInstallScriptOpts): string {
  void opts.depsUnchanged
  const items: InstallSwapItem[] = [
    { name: opts.sourceFolder, kind: 'dir' },
    ...opts.rootFiles.map((f) => ({ name: f, kind: 'file' as const }))
  ]
  if (opts.installDepsAuto) {
    items.push({ name: 'node_modules', kind: 'dir' })
  }
  return buildInstallScript({
    target: opts.target,
    tmpArchive: opts.tmpArchive,
    items,
    archiveDirs: [opts.sourceFolder],
    archiveFiles: [...opts.rootFiles],
    installDepsAuto: opts.installDepsAuto,
    hasLockFile: opts.hasLockFile,
    npmShellInit: opts.npmShellInit
  })
}

export type BackendRestoreScriptOpts = {
  target: string
  sourceFolder: string
  rootFiles: readonly string[]
  plan?: readonly RollbackPlanItem[]
}

/** Health rollback from the fixed aside using the install PLAN lines. */
export function buildBackendRestoreScript(opts: BackendRestoreScriptOpts): string {
  const plan: readonly RollbackPlanItem[] =
    opts.plan ??
    [
      { item: opts.sourceFolder, had: 1 as const, kind: 'dir' as const },
      ...opts.rootFiles.map((f) => ({ item: f, had: 1 as const, kind: 'file' as const }))
    ]
  return buildRollbackScript(opts.target, plan)
}

export const buildBackendRestoreFromOldScript = buildBackendRestoreScript

export type RestartScriptOpts = {
  backendRoot: string
  pm2Name: string
}

export function buildRestartScript(opts: RestartScriptOpts): string {
  return ['set -e', 'cd ' + quoteShellSingle(opts.backendRoot), 'pm2 restart ' + quoteShellSingle(opts.pm2Name)].join(
    '\n'
  )
}

export function buildCurlHttpStatusScript(url: string): string {
  return `curl -fsS -o /dev/null -w '%{http_code}' --max-time 5 ${quoteShellSingle(url)}`
}

export type InstallDepsScriptOpts = {
  backendRoot: string
  hasLockFile: boolean
  npmShellInit?: string
}

function npmInstallLinesForCd(cdTarget: string, hasLockFile: boolean, shellInit?: string): string[] {
  const npmInner = hasLockFile
    ? 'npm ci --omit=dev --no-audit --no-fund'
    : 'npm install --omit=dev --no-audit --no-fund'
  const npmQuoted = quoteBashLc(npmInner, shellInit)
  return [
    'cd ' + cdTarget,
    'if command -v timeout >/dev/null 2>&1; then',
    '  timeout 900 bash -lc ' + npmQuoted,
    'else',
    '  bash -lc ' + npmQuoted,
    'fi'
  ]
}

export function buildInstallDepsScript(opts: InstallDepsScriptOpts): string {
  const root = quoteShellSingle(opts.backendRoot.replace(/\/+$/, ''))
  return ['set -e', ...npmInstallLinesForCd(root, opts.hasLockFile, opts.npmShellInit)].join('\n')
}

const POSIX_ABS = /^\/([^/\0]+(\/[^/\0]+)*)?\/?$/

export function assertValidRemotePath(path: string, label: string): void {
  const t = path.trim()
  if (!t.startsWith('/') || t === '/') {
    throw new Error(`"remotePath" for '${label}' must be an absolute POSIX path and cannot be "/".`)
  }
  if (!POSIX_ABS.test(t)) {
    throw new Error(`"remotePath" for '${label}' must be an absolute POSIX path.`)
  }
  if (t.includes('..')) {
    throw new Error(`"remotePath" for '${label}' must not contain "..".`)
  }
  const slashCount = (t.replace(/\/+$/, '').match(/\//g) || []).length
  if (slashCount < 2) {
    throw new Error(
      `"remotePath" for '${label}' must be at least two levels deep, e.g. /var/www/myapp/backend-main.`
    )
  }
}

export function assertSafeFolderName(name: string, field: string, label: string): void {
  const t = name.trim()
  if (!t || t.includes('/') || t.includes('..')) {
    throw new Error(`'${label}' ${field} must be a single folder/file name without "/" or "..".`)
  }
}

/** @deprecated Use FRONTEND_ROLLBACK from aside model */
export const FRONTEND_ROLLBACK_EXIT_CRITICAL = 4