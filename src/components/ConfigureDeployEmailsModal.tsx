import { useId, useState } from 'react'
import type { SavedProject, SmtpSettings } from '@shared/types'
import { effectiveProjectName, isSmtpConfigured, normalizeEmailList } from '@shared/types'
import { Modal, ModalActions } from './Modal'
import { Icon } from './Icon'

export type SmtpDraft = {
  host: string
  port: string
  secure: boolean
  user: string
  from: string
  passwordInput: string
}

export function smtpDraftFromSettings(smtp: SmtpSettings | undefined): SmtpDraft {
  return {
    host: smtp?.host?.trim() ?? '',
    port: smtp?.port != null ? String(smtp.port) : '587',
    secure: smtp?.secure === true,
    user: smtp?.user?.trim() ?? '',
    from: smtp?.from?.trim() ?? '',
    passwordInput: ''
  }
}

type Props = {
  project: SavedProject
  smtp: SmtpSettings | undefined
  closing?: boolean
  onClose: () => void
  onSave: (emails: string[]) => void | Promise<void>
}

export function ConfigureDeployEmailsModal({ project, smtp, closing, onClose, onSave }: Props) {
  const [recipients, setRecipients] = useState<string[]>(() => [...(project.deployNotifyEmails ?? [])])
  const [emailInput, setEmailInput] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const idEmail = useId()

  const name = effectiveProjectName(project)

  const addEmail = () => {
    setError('')
    const next = normalizeEmailList([...recipients, emailInput])
    if (!emailInput.trim()) return
    const added = normalizeEmailList([emailInput])
    if (!added.length) {
      setError('Enter a valid email address.')
      return
    }
    if (recipients.includes(added[0]!)) {
      setError('That address is already on the list.')
      return
    }
    setRecipients(next)
    setEmailInput('')
  }

  const removeEmail = (email: string) => {
    setRecipients((list) => list.filter((e) => e !== email))
  }

  const handleSave = async () => {
    setError('')
    const emails = normalizeEmailList(recipients)
    if (emails.length !== recipients.length) {
      setRecipients(emails)
    }

    if (emails.length > 0) {
      if (!isSmtpConfigured(smtp)) {
        setError('Set up the mail server under Settings → General before saving recipients.')
        return
      }
      if (!smtp?.protectedPassword) {
        setError('Add an SMTP password under Settings → General before saving recipients.')
        return
      }
    }

    setSaving(true)
    try {
      await onSave(emails)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Configure emails" onClose={onClose} closing={closing}>
      <p className="text-muted text-sm">
        Success notifications for {name} are sent only after a deploy completes successfully. Mail server settings live
        under Settings → General.
      </p>

      <section className="email-config-section">
        <h3 className="email-config-heading">Recipients (this project)</h3>
        <div className="email-recipient-add">
          <label className="email-recipient-add-field" htmlFor={idEmail}>
            Email
            <input
              id={idEmail}
              type="email"
              value={emailInput}
              disabled={saving}
              placeholder="name@company.com"
              onChange={(e) => setEmailInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addEmail()
                }
              }}
            />
          </label>
          <button type="button" className="btn" disabled={saving || !emailInput.trim()} onClick={addEmail}>
            Add
          </button>
        </div>
        {recipients.length === 0 ? (
          <p className="field-hint">No recipients — add at least one to enable notifications.</p>
        ) : (
          <ul className="email-recipient-list">
            {recipients.map((email) => (
              <li key={email} className="email-recipient-item">
                <span className="truncate">{email}</span>
                <button
                  type="button"
                  className="btn btn-icon btn-ghost"
                  aria-label={`Remove ${email}`}
                  disabled={saving}
                  onClick={() => removeEmail(email)}
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error ? (
        <p className="callout callout-danger callout-inline" role="alert">
          {error}
        </p>
      ) : null}

      <ModalActions>
        <button type="button" className="btn" disabled={saving} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSave()}>
          Save
        </button>
      </ModalActions>
    </Modal>
  )
}