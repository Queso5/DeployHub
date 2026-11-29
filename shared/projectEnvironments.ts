import type { ProjectEnvironment, SavedProject } from './types'

function joinProjectPath(projectPath: string, relPath: string): string {
  const base = projectPath.replace(/[/\\]+$/, '')
  const rel = relPath.replace(/^[/\\]+/, '')
  const sep = base.includes('\\') ? '\\' : '/'
  return `${base}${sep}${rel.replace(/\//g, sep)}`
}

/**
 * Resolve the absolute path to a deploy.config.json for the given environment.
 */
export function resolveEnvConfigPath(projectPath: string, env: ProjectEnvironment): string {
  return joinProjectPath(projectPath, env.configRelPath)
}

/**
 * Returns the stable backup-folder segment for this environment.
 * This is `env.backupSegment` (never the display name, to survive renames).
 */
export function resolveEnvBackupSegment(env: ProjectEnvironment): string {
  return env.backupSegment
}

/**
 * Returns the first environment of a project, or undefined.
 * Callers should always guarantee at least one env via migration.
 */
export function firstEnvironment(project: SavedProject): ProjectEnvironment | undefined {
  return project.environments?.[0]
}

/**
 * Find an environment by id, returning undefined if not found.
 */
export function findEnvironment(
  project: SavedProject,
  environmentId: string
): ProjectEnvironment | undefined {
  return project.environments?.find((e) => e.id === environmentId)
}

/** Resolve environment for deploy; throws if id is missing or unknown (no silent fallback). */
export function requireEnvironment(
  project: SavedProject,
  environmentId: string
): ProjectEnvironment {
  const id = environmentId.trim()
  if (!id) {
    throw new Error('No environment selected. Choose an environment tab on Deploy, then try again.')
  }
  const env = findEnvironment(project, id)
  if (!env) {
    throw new Error(
      `Environment not found in saved settings. Re-open the project, select an environment tab, and try again.`
    )
  }
  return env
}

/** SSH user for deploy on this environment (per-env only). */
export function resolveEnvUser(_project: SavedProject, env: ProjectEnvironment): string {
  return env.defaultUser.trim()
}

const DEPLOY_CONFIG_SUFFIX = '-deploy.config.json'
const LEGACY_DEPLOY_CONFIG = 'deploy.config.json'

/** Safe filename slug from a display name. */
export function slugifyEnvName(name: string): string {
  const safe =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 32) || 'env'
  return safe
}

export function isDeployConfigCandidate(fileName: string): boolean {
  const base = fileName.replace(/^[/\\]+/, '').split(/[/\\]/).pop() ?? ''
  if (base === LEGACY_DEPLOY_CONFIG) return true
  return base.endsWith(DEPLOY_CONFIG_SUFFIX) && base.length > DEPLOY_CONFIG_SUFFIX.length
}

/** Basename must be a deploy config candidate (no path segments). */
export function environmentConfigFileName(slug: string, envId?: string): string {
  const s = slugifyEnvName(slug) || 'env'
  if (!envId) return `${s}${DEPLOY_CONFIG_SUFFIX}`
  const short = envId.replace(/-/g, '').slice(0, 8)
  return `${s}-${short}${DEPLOY_CONFIG_SUFFIX}`
}

export function configRelPathForNewEnvironment(
  displayName: string,
  envId: string,
  takenRelPaths: readonly string[]
): string {
  const slug = slugifyEnvName(displayName)
  const taken = new Set(takenRelPaths.map((p) => p.replace(/\\/g, '/')))
  let candidate = environmentConfigFileName(slug)
  if (!taken.has(candidate)) return candidate
  candidate = environmentConfigFileName(slug, envId)
  if (!taken.has(candidate)) return candidate
  let i = 2
  while (taken.has(candidate)) {
    candidate = `${slug}-${i}${DEPLOY_CONFIG_SUFFIX}`
    i++
  }
  return candidate
}

function titleCaseWord(word: string): string {
  if (!word) return word
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
}

/**
 * Environment tab label from a config filename: `uat-deploy.config.json` → `uat`.
 * Uses the slug before `-deploy.config.json` (not title-case or aliases).
 */
export function displayNameFromConfigFile(relOrBase: string): string {
  const base = relOrBase.replace(/^[/\\]+/, '').split(/[/\\]/).pop() ?? relOrBase
  if (base === LEGACY_DEPLOY_CONFIG) return 'Default'
  if (!base.endsWith(DEPLOY_CONFIG_SUFFIX)) return titleCaseWord(base.replace(/\.json$/i, ''))
  let stem = base.slice(0, -DEPLOY_CONFIG_SUFFIX.length)
  const idSuffix = stem.match(/-([a-f0-9]{8})$/i)
  if (idSuffix) stem = stem.slice(0, -(idSuffix[0].length))
  return stem.trim() || 'env'
}
