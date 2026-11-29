import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Load `.env` into process.env so `GH_TOKEN` / `DEPLOYHUB_GH_UPDATE_TOKEN` work for build + publish. */
function loadDotEnv() {
  const path = join(projectRoot, '.env')
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    const value = trimmed.slice(eq + 1).trim()
    if (!key || process.env[key] !== undefined) continue
    process.env[key] = value
  }
}

loadDotEnv()

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: true, env: process.env })
  if (r.status !== 0) process.exit(r.status ?? 1)
}

const publish = process.argv.includes('--publish')
const publishArgs = publish ? ['--publish', 'always'] : []

run('npm', ['run', 'build'])

/** @type {string[][]} */
const ebInvocations = []

if (process.platform === 'win32') {
  ebInvocations.push(['--win', 'nsis', ...publishArgs])
} else if (process.platform === 'darwin') {
  ebInvocations.push(['--mac', 'dmg', ...publishArgs])
  ebInvocations.push(['--win', 'nsis', ...publishArgs])
} else {
  console.error('dist: build installers on Windows (NSIS) or macOS (DMG + optional NSIS).')
  process.exit(1)
}

for (const args of ebInvocations) {
  run('npx', ['electron-builder', ...args])
}