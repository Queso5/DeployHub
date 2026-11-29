import { isAbsolute, join, relative, resolve, sep } from 'path'

export function resolveConfigPathInProject(projectPath: string, configRelPath: string): string {
  const rel = configRelPath.replace(/\\/g, '/').trim()
  if (!rel || rel.includes('..')) {
    throw new Error('Invalid config path')
  }
  const root = resolve(projectPath.replace(/[/\\]+$/, ''))
  const candidate = resolve(join(root, rel))
  const rootPrefix = root.endsWith(sep) ? root : root + sep
  if (candidate !== root && !candidate.startsWith(rootPrefix)) {
    throw new Error('Config path must stay inside the project folder')
  }
  const relCheck = relative(root, candidate)
  if (isAbsolute(relCheck) || relCheck.split(/[/\\]/).includes('..')) {
    throw new Error('Config path must stay inside the project folder')
  }
  return candidate
}

export function relativeConfigPathInProject(projectPath: string, absoluteFilePath: string): string | null {
  const root = resolve(projectPath.replace(/[/\\]+$/, ''))
  const abs = resolve(absoluteFilePath)
  const rel = relative(root, abs)
  if (isAbsolute(rel) || rel.split(/[/\\]/).includes('..')) return null
  return rel.replace(/\\/g, '/')
}