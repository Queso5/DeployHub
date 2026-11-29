import nodemailer from 'nodemailer'
import type { AppSettings } from './types'
import { describeSelection } from './nodeLabels'
import { isSmtpConfigured } from './types'

export type DeploySuccessEmailPayload = {
  projectName: string
  branch: string
  host: string
  port: number
  startedAt: string
  finishedAt: string
  nodeVersion?: string | null
  pathNodeVersion?: string | null
  frontendCount: number
  backendCount: number
}

export type DeployEmailSendResult =
  | { kind: 'skipped'; reason: string }
  | { kind: 'sent'; count: number }
  | { kind: 'failed'; reason: string; partial?: number }

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatLocalTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString()
}

export function buildDeploySuccessEmailHtml(payload: DeploySuccessEmailPayload): string {
  const project = escapeHtml(payload.projectName)
  const branch = escapeHtml(payload.branch)
  const server = escapeHtml(`${payload.host}:${payload.port}`)
  const started = escapeHtml(formatLocalTime(payload.startedAt))
  const finished = escapeHtml(formatLocalTime(payload.finishedAt))
  const finishedIso = escapeHtml(payload.finishedAt)
  const nodeLine =
    payload.frontendCount > 0
      ? escapeHtml(describeSelection(payload.nodeVersion ?? null, payload.pathNodeVersion ?? null))
      : ''
  const targets = escapeHtml(
    `${payload.frontendCount} frontend(s), ${payload.backendCount} backend(s)`
  )

  const nodeRow =
    nodeLine.length > 0
      ? `<tr>
          <td style="padding:10px 14px;color:#8b949e;font-size:13px;border-top:1px solid #30363d;">Node build</td>
          <td style="padding:10px 14px;color:#e6edf3;font-size:13px;border-top:1px solid #30363d;">${nodeLine}</td>
        </tr>`
      : ''

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DeployHub — deployment successful</title>
</head>
<body style="margin:0;padding:24px;background:#0d1117;font-family:Segoe UI,system-ui,-apple-system,sans-serif;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;">
    <tr>
      <td style="background:#161b22;border:1px solid #30363d;border-radius:10px;padding:24px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td>
              <span style="display:inline-block;background:#238636;color:#ffffff;font-size:12px;font-weight:600;padding:4px 10px;border-radius:6px;">Success</span>
            </td>
          </tr>
          <tr>
            <td style="padding-top:16px;font-size:20px;font-weight:600;color:#e6edf3;">DeployHub</td>
          </tr>
          <tr>
            <td style="padding-top:4px;font-size:14px;color:#8b949e;">Deployment completed successfully</td>
          </tr>
        </table>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;border:1px solid #30363d;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="padding:10px 14px;color:#8b949e;font-size:13px;width:38%;">Project</td>
            <td style="padding:10px 14px;color:#e6edf3;font-size:13px;font-weight:600;">${project}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#8b949e;font-size:13px;border-top:1px solid #30363d;">Branch</td>
            <td style="padding:10px 14px;color:#e6edf3;font-size:13px;border-top:1px solid #30363d;">${branch}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#8b949e;font-size:13px;border-top:1px solid #30363d;">Server</td>
            <td style="padding:10px 14px;color:#e6edf3;font-size:13px;border-top:1px solid #30363d;">${server}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#8b949e;font-size:13px;border-top:1px solid #30363d;">Targets</td>
            <td style="padding:10px 14px;color:#e6edf3;font-size:13px;border-top:1px solid #30363d;">${targets}</td>
          </tr>
          ${nodeRow}
          <tr>
            <td style="padding:10px 14px;color:#8b949e;font-size:13px;border-top:1px solid #30363d;">Started</td>
            <td style="padding:10px 14px;color:#e6edf3;font-size:13px;border-top:1px solid #30363d;">${started}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#8b949e;font-size:13px;border-top:1px solid #30363d;">Finished</td>
            <td style="padding:10px 14px;color:#e6edf3;font-size:13px;border-top:1px solid #30363d;" title="${finishedIso}">${finished}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#8b949e;font-size:13px;border-top:1px solid #30363d;">Status</td>
            <td style="padding:10px 14px;color:#3fb950;font-size:13px;font-weight:600;border-top:1px solid #30363d;">Deployed</td>
          </tr>
        </table>
        <p style="margin:20px 0 0;font-size:12px;color:#6e7681;">Sent by DeployHub</p>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export function buildDeploySuccessEmailSubject(projectName: string): string {
  const name = projectName.trim() || 'Project'
  return `DeployHub: ${name} deployed successfully`
}

export async function sendDeploySuccessNotification(
  settings: AppSettings,
  projectId: string,
  payload: DeploySuccessEmailPayload,
  decryptPassword: (stored: string | null | undefined) => string
): Promise<DeployEmailSendResult> {
  const project = settings.projects.find((p) => p.id === projectId)
  const recipients = project?.deployNotifyEmails ?? []
  if (!recipients.length) {
    return { kind: 'skipped', reason: 'no notification recipients configured' }
  }

  const smtp = settings.smtp
  if (!isSmtpConfigured(smtp)) {
    return { kind: 'skipped', reason: 'SMTP is not fully configured' }
  }

  const password = decryptPassword(smtp!.protectedPassword)
  const secure = smtp!.secure === true
  const transporter = nodemailer.createTransport({
    host: smtp!.host.trim(),
    port: smtp!.port,
    secure,
    auth: {
      user: smtp!.user.trim(),
      pass: password
    }
  })

  const from = smtp!.from.trim()
  const subject = buildDeploySuccessEmailSubject(payload.projectName)
  const html = buildDeploySuccessEmailHtml(payload)

  const results = await Promise.allSettled(
    recipients.map((to) =>
      transporter.sendMail({
        from,
        to,
        subject,
        html
      })
    )
  )

  const sent = results.filter((r) => r.status === 'fulfilled').length
  const failed = results.filter((r) => r.status === 'rejected')
  if (failed.length === 0) {
    return { kind: 'sent', count: sent }
  }
  if (sent > 0) {
    const first = failed[0] as PromiseRejectedResult
    const msg = first.reason instanceof Error ? first.reason.message : String(first.reason)
    return { kind: 'failed', reason: msg, partial: sent }
  }
  const first = failed[0] as PromiseRejectedResult
  const msg = first.reason instanceof Error ? first.reason.message : String(first.reason)
  return { kind: 'failed', reason: msg }
}

export function formatDeployEmailLogLine(result: DeployEmailSendResult): string {
  switch (result.kind) {
    case 'skipped':
      return `Email: skipped — ${result.reason}.`
    case 'sent':
      return `Email: sent to ${result.count} recipient(s).`
    case 'failed':
      if (result.partial != null && result.partial > 0) {
        return `Email: sent to ${result.partial} recipient(s); some failed — ${result.reason}`
      }
      return `Email: failed — ${result.reason}`
  }
}