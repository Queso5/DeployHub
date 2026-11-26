import { writeFileSync } from 'fs'
import {
  buildBackendInstallScript,
  buildBackendRestoreScript,
  buildFrontendInstallScript,
  buildInstallDepsScript,
  buildRestartScript
} from '../shared/deployRemoteScripts.ts'

const fence = (body) => ['```bash', body, '```'].join('\n')

const sections = ['# Generated remote install scripts', '', 'Redacted placeholders only.', '']

sections.push(
  '## buildBackendInstallScript — installDeps auto (deps changed)',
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
  '## buildBackendInstallScript — code-only (deps unchanged)',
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
  '## buildFrontendInstallScript',
  '',
  fence(
    buildFrontendInstallScript({
      target: '/var/www/app/frontend',
      folderName: 'dist',
      tmpArchive: '/tmp/deployhub_REDACTED.tgz'
    })
  ),
  ''
)

sections.push(
  '## buildBackendRestoreScript',
  '',
  fence(
    buildBackendRestoreScript({
      target: '/var/www/app/api',
      sourceFolder: 'src',
      rootFiles: ['package.json', 'package-lock.json', 'server.js']
    })
  ),
  ''
)

sections.push(
  '## buildInstallDepsScript',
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