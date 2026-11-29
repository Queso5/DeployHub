import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { AppSettings, SmtpSettings } from '@shared/types'
import { isSmtpConfigured } from '@shared/types'
import { TrustedHostsPanel } from './TrustedHostsPanel'
import { smtpDraftFromSettings, type SmtpDraft } from './ConfigureDeployEmailsModal'

type GeneralDraft = {
  backupRoot: string
  backupKeep: string
  smtp: SmtpDraft
}

function draftFromSettings(settings: AppSettings): GeneralDraft {
  return {
    backupRoot: settings.backupRoot?.trim() ?? '',
    backupKeep: String(settings.backupKeep ?? 3),
    smtp: smtpDraftFromSettings(settings.smtp)
  }
}

type Props = {
  settings: AppSettings
  onSave: (next: AppSettings) => Promise<void>
  onReloadSettings: () => Promise<void>
  onLog: (line: string) => void
}

export function SettingsGeneralPanel({ settings, onSave, onReloadSettings, onLog }: Props) {
  const [draft, setDraft] = useState<GeneralDraft>(() => draftFromSettings(settings))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const idBackupRoot = useId()
  const idBackupKeep = useId()
  const idHost = useId()
  const idPort = useId()
  const idUser = useId()
  const idFrom = useId()
  const idPassword = useId()

  useEffect(() => {
    setDraft(draftFromSettings(settings))
    setError('')
  }, [settings])

  const hasPasswordOnDisk = !!settings.smtp?.protectedPassword

  const smtpPreview = useMemo((): SmtpSettings => {
    const port = Number(draft.smtp.port.trim()) || 0
    return {
      host: draft.smtp.host,
      port,
      secure: draft.smtp.secure,
      user: draft.smtp.user,
      from: draft.smtp.from,
      protectedPassword: hasPasswordOnDisk ? '***' : null
    }
  }, [draft.smtp, hasPasswordOnDisk])

  const dirty = useMemo(() => {
    const base = draftFromSettings(settings)
    return (
      draft.backupRoot !== base.backupRoot ||
      draft.backupKeep !== base.backupKeep ||
      draft.smtp.host !== base.smtp.host ||
      draft.smtp.port !== base.smtp.port ||
      draft.smtp.secure !== base.smtp.secure ||
      draft.smtp.user !== base.smtp.user ||
      draft.smtp.from !== base.smtp.from ||
      draft.smtp.passwordInput !== ''
    )
  }, [draft, settings])

  const pickBackupRoot = useCallback(async () => {
    setError('')
    const r = await window.deployHub.settings.pickBackupRoot()
    if (!r.ok) {
      if (r.error) setError(r.error)
      return
    }
    setDraft((d) => ({ ...d, backupRoot: r.backupRoot }))
    await onReloadSettings()
    onLog('Backup folder updated.')
  }, [onLog, onReloadSettings])

  const openBackups = useCallback(async () => {
    const r = await window.deployHub.backups.openRoot()
    if (!r.ok) alert(r.error)
  }, [])

  const save = useCallback(async () => {
    setError('')
    const keepRaw = Number(draft.backupKeep.trim())
    if (!Number.isFinite(keepRaw) || keepRaw < 1 || keepRaw > 20) {
      setError('Keep versions must be a number from 1 to 20.')
      return
    }

    const port = Number(draft.smtp.port.trim())
    const hasSmtpInput =
      draft.smtp.host.trim() ||
      draft.smtp.user.trim() ||
      draft.smtp.from.trim() ||
      draft.smtp.passwordInput.trim()

    if (hasSmtpInput) {
      if (!Number.isFinite(port) || port <= 0 || port > 65535) {
        setError('SMTP port must be between 1 and 65535.')
        return
      }
      if (isSmtpConfigured(smtpPreview) && !hasPasswordOnDisk && !draft.smtp.passwordInput.trim()) {
        setError('Enter the SMTP password.')
        return
      }
    }

    const prevSmtp = settings.smtp
    let protectedPassword: string | null | undefined = prevSmtp?.protectedPassword ?? null
    if (draft.smtp.passwordInput.trim()) {
      protectedPassword = draft.smtp.passwordInput
    } else if (prevSmtp?.protectedPassword) {
      protectedPassword = '***'
    }

    const smtpPartial: SmtpSettings = {
      host: draft.smtp.host.trim(),
      port: Number.isFinite(port) && port > 0 ? port : 587,
      secure: draft.smtp.secure,
      user: draft.smtp.user.trim(),
      from: draft.smtp.from.trim(),
      protectedPassword
    }

    const smtp: SmtpSettings | undefined = isSmtpConfigured(smtpPartial)
      ? smtpPartial
      : hasSmtpInput
        ? smtpPartial
        : settings.smtp

    setBusy(true)
    try {
      const next: AppSettings = {
        ...settings,
        backupRoot: draft.backupRoot.trim() || null,
        backupKeep: keepRaw,
        smtp
      }
      await onSave(next)
      onLog('General settings saved.')
    } catch (ex) {
      const msg = (ex as Error).message
      setError(msg)
      alert(msg)
    } finally {
      setBusy(false)
    }
  }, [draft, onLog, onSave, settings, smtpPreview, hasPasswordOnDisk])

  return (
    <article className="project-settings-detail settings-general-detail">
      <header className="project-settings-detail-header">
        <h2 className="deploy-detail-title">General</h2>
        <p className="field-hint">Saved to your app data folder when you click Save.</p>
      </header>
      <div className="project-settings-form-wrap">
        <section className="settings-general-section">
          <h3 className="email-config-heading">Local backups</h3>
          <p className="field-hint text-sm">
            Downloaded server snapshots before each deploy (when enabled in deploy.config.json).
          </p>
          <div className="form-grid">
            <label htmlFor={idBackupRoot} className="form-grid-span">
              Backup folder
              <div className="row">
                <input
                  id={idBackupRoot}
                  className="row-grow"
                  value={draft.backupRoot}
                  disabled={busy}
                  onChange={(e) => setDraft((d) => ({ ...d, backupRoot: e.target.value }))}
                />
                <button type="button" className="btn" disabled={busy} onClick={() => void pickBackupRoot()}>
                  Browse…
                </button>
              </div>
            </label>
            <label htmlFor={idBackupKeep}>
              Default keep (per target)
              <input
                id={idBackupKeep}
                inputMode="numeric"
                value={draft.backupKeep}
                disabled={busy}
                onChange={(e) => setDraft((d) => ({ ...d, backupKeep: e.target.value }))}
              />
            </label>
          </div>
          <div className="settings-general-inline-actions">
            <button type="button" className="btn btn-compact" disabled={busy} onClick={() => void openBackups()}>
              Open backups folder
            </button>
          </div>
        </section>

        <section className="settings-general-section email-config-section">
          <h3 className="email-config-heading">Mail server</h3>
          <p className="field-hint text-sm">
            Used for deploy success emails (configure recipients per project on the Deploy page).
          </p>
          <div className="form-grid">
            <label htmlFor={idHost}>
              SMTP host
              <input
                id={idHost}
                value={draft.smtp.host}
                disabled={busy}
                onChange={(e) => setDraft((d) => ({ ...d, smtp: { ...d.smtp, host: e.target.value } }))}
                placeholder="smtp.example.com"
              />
            </label>
            <label htmlFor={idPort}>
              Port
              <input
                id={idPort}
                inputMode="numeric"
                value={draft.smtp.port}
                disabled={busy}
                onChange={(e) => setDraft((d) => ({ ...d, smtp: { ...d.smtp, port: e.target.value } }))}
              />
            </label>
            <label className="form-grid-span label-check" htmlFor={`${idHost}-secure`}>
              <input
                id={`${idHost}-secure`}
                type="checkbox"
                checked={draft.smtp.secure}
                disabled={busy}
                onChange={(e) => setDraft((d) => ({ ...d, smtp: { ...d.smtp, secure: e.target.checked } }))}
              />
              Use TLS (SMTPS)
            </label>
            <label htmlFor={idUser}>
              Username
              <input
                id={idUser}
                value={draft.smtp.user}
                disabled={busy}
                autoComplete="username"
                onChange={(e) => setDraft((d) => ({ ...d, smtp: { ...d.smtp, user: e.target.value } }))}
              />
            </label>
            <label htmlFor={idFrom}>
              From address
              <input
                id={idFrom}
                value={draft.smtp.from}
                disabled={busy}
                placeholder="DeployHub &lt;noreply@example.com&gt;"
                onChange={(e) => setDraft((d) => ({ ...d, smtp: { ...d.smtp, from: e.target.value } }))}
              />
            </label>
            <label htmlFor={idPassword} className="form-grid-span">
              SMTP password
              <input
                id={idPassword}
                type="password"
                value={draft.smtp.passwordInput}
                disabled={busy}
                autoComplete="new-password"
                placeholder={hasPasswordOnDisk ? 'Leave blank to keep saved password' : ''}
                onChange={(e) => setDraft((d) => ({ ...d, smtp: { ...d.smtp, passwordInput: e.target.value } }))}
              />
            </label>
          </div>
        </section>

        <TrustedHostsPanel onLog={onLog} />

        {error ? (
          <p className="callout callout-danger callout-inline" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="detail-form-footer">
        <button type="button" className="btn btn-primary" disabled={busy || !dirty} onClick={() => void save()}>
          Save
        </button>
      </div>
    </article>
  )
}