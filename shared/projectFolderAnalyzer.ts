import { existsSync, readFileSync, readdirSync } from 'fs'
import { join } from 'path'

const skipDirNames = new Set(
  [
    '.git',
    '.vs',
    '.vscode',
    '.idea',
    'node_modules',
    'bin',
    'obj',
    'dist',
    'build',
    'out',
    '.github',
    'coverage'
  ].map((s) => s.toLowerCase())
)

export function listCandidateFolders(projectRoot: string): string[] {
  if (!existsSync(projectRoot)) return []
  return readdirSync(projectRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter(
      (n) =>
        n &&
        !n.startsWith('.') &&
        !skipDirNames.has(n.toLowerCase())
    )
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

export function suggestIsFrontend(projectRoot: string, folderName: string): boolean {
  const pkg = join(projectRoot, folderName, 'package.json')
  if (!existsSync(pkg)) return false
  const text = readFileSync(pkg, 'utf8').toLowerCase()
  return (
    text.includes('"vite"') ||
    text.includes('"react"') ||
    text.includes('"vue"') ||
    text.includes('"angular"') ||
    text.includes('"webpack"') ||
    text.includes('"next"')
  )
}