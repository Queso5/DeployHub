import { spawnSync } from 'node:child_process'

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