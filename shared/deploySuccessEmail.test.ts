import { describe, expect, it } from 'vitest'
import {
  buildDeploySuccessEmailHtml,
  buildDeploySuccessEmailSubject,
  sendDeploySuccessNotification,
  type DeploySuccessEmailPayload
} from './deploySuccessEmail'
import { normalizeEmailList } from './types'
import type { AppSettings } from './types'

const payload: DeploySuccessEmailPayload = {
  projectName: 'Demo App',
  branch: 'main',
  host: '139.59.45.237',
  port: 22,
  startedAt: '2026-01-15T10:00:00.000Z',
  finishedAt: '2026-01-15T10:05:00.000Z',
  nodeVersion: '22.19.0',
  frontendCount: 2,
  backendCount: 1
}

describe('normalizeEmailList', () => {
  it('dedupes and lowercases valid emails', () => {
    expect(normalizeEmailList(['  A@B.COM ', 'a@b.com', 'bad', 'x@y.z'])).toEqual(['a@b.com', 'x@y.z'])
  })
})

describe('buildDeploySuccessEmailHtml', () => {
  it('includes success status and key fields', () => {
    const html = buildDeploySuccessEmailHtml(payload)
    expect(html).toContain('Success')
    expect(html).toContain('Demo App')
    expect(html).toContain('main')
    expect(html).toContain('139.59.45.237:22')
    expect(html).toContain('2 frontend(s), 1 backend(s)')
    expect(html).toContain('Deployed')
  })
})

describe('buildDeploySuccessEmailSubject', () => {
  it('uses project name', () => {
    expect(buildDeploySuccessEmailSubject('Demo App')).toBe('DeployHub: Demo App deployed successfully')
  })
})

describe('sendDeploySuccessNotification', () => {
  const baseSettings: AppSettings = {
    projects: [
      {
        id: 'p1',
        displayName: 'Demo',
        projectPath: '/p',
        keyPath: '',
        defaultUser: 'root',
        deployNotifyEmails: ['a@example.com']
      }
    ],
    knownHosts: {},
    smtp: {
      host: 'smtp.example.com',
      port: 587,
      user: 'user',
      from: 'DeployHub <noreply@example.com>',
      protectedPassword: 'enc'
    }
  }

  it('skips when no recipients', async () => {
    const settings = {
      ...baseSettings,
      projects: [{ ...baseSettings.projects[0]!, deployNotifyEmails: [] }]
    }
    const r = await sendDeploySuccessNotification(settings, 'p1', payload, () => '')
    expect(r).toEqual({ kind: 'skipped', reason: 'no notification recipients configured' })
  })

  it('skips when SMTP incomplete', async () => {
    const settings = { ...baseSettings, smtp: { host: '', port: 587, user: '', from: '' } }
    const r = await sendDeploySuccessNotification(settings, 'p1', payload, () => '')
    expect(r).toEqual({ kind: 'skipped', reason: 'SMTP is not fully configured' })
  })
})