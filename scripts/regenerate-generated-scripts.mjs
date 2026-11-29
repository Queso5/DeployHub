import { writeFileSync } from 'fs'
import {
  buildBackendInstallScript,
  buildBackendRestoreScript,
  buildFinalizeScript,
  buildFrontendInstallScript,
  buildInstallDepsScript,
  buildRestartScript
} from '../shared/deployRemoteScripts.ts'

const fence = (body) => ['```bash', body, '```'].join('\n')

const sections = ['# Generated remote install scripts', '', 'Redacted placeholders only.', '']

sections.push(
  '## buildInstallScript (backend, installDeps auto)',
  '',
  fence(
    buildBackendInstallScript({
      target: '/var/www/app/api',
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      tmpArchive: '/tmp/deployhub_REDACTED.tgz',
      installDepsAuto: true,
      hasLockFile: true
    })
  ),
  ''
)

sections.push(
  '## buildInstallScript (backend, code-only)',
  '',
  fence(
    buildBackendInstallScript({
      target: '/var/www/app/api',
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      tmpArchive: '/tmp/deployhub_REDACTED.tgz',
      depsUnchanged: true
    })
  ),
  ''
)

sections.push(
  '## buildInstallScript (frontend dist)',
  '',
  fence(
    buildFrontendInstallScript({
      target: '/var/www/app/frontend',
      tmpArchive: '/tmp/deployhub_REDACTED.tgz',
      items: [{ name: 'dist', kind: 'dir' }],
      archiveDirs: ['dist'],
      archiveFiles: []
    })
  ),
  ''
)

sections.push(
  '## buildFinalizeScript',
  '',
  fence(buildFinalizeScript('/var/www/app/api')),
  ''
)

sections.push(
  '## buildRollbackScript',
  '',
  fence(
    buildBackendRestoreScript({
      target: '/var/www/app/api',
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js'],
      plan: [
        { item: 'src', had: 1, kind: 'dir' },
        { item: 'package.json', had: 1, kind: 'file' },
        { item: 'package-lock.json', had: 1, kind: 'file' },
        { item: 'server.js', had: 1, kind: 'file' }
      ]
    })
  ),
  ''
)

sections.push(
  '## buildInstallDepsScript (standalone)',
  '',
  fence(buildInstallDepsScript({ backendRoot: '/var/www/app/api', hasLockFile: true })),
  ''
)

sections.push(
  '## buildRestartScript',
  '',
  fence(buildRestartScript({ backendRoot: '/var/www/app/api', pm2Name: 'app-api' })),
  ''
)

writeFileSync('docs/generated-scripts.md', sections.join('\n'))
console.log('wrote docs/generated-scripts.md')