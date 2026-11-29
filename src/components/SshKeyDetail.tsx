import { memo } from 'react'
import type { KeyRow } from './sshKeyTypes'
import { Icon } from './Icon'
import { TrustedHostsPanel } from './TrustedHostsPanel'

type KeyDetails = {
  publicKeyLine: string
  fingerprintDisplay: string
}

type Props = {
  selected: KeyRow
  details: KeyDetails | null
  fingerprintFieldId: string
  publicKeyFieldId: string
  onTest: () => void
  onDelete: () => void
  onLog: (line: string) => void
}

export const SshKeyDetail = memo(function SshKeyDetail({
  selected,
  details,
  fingerprintFieldId,
  publicKeyFieldId,
  onTest,
  onDelete,
  onLog
}: Props) {
  return (
    <article className="ssh-key-detail">
      <header className="ssh-key-detail-header">
        <h2 className="deploy-detail-title tooltip-host" data-tooltip={selected.name}>
          <span className="truncate">{selected.name}</span>
        </h2>
        <div className="ssh-key-detail-actions">
          <button type="button" className="btn btn-compact" onClick={onTest}>
            Test connection
          </button>
          <button
            type="button"
            className="btn btn-compact"
            disabled={!details}
            onClick={() => details && navigator.clipboard.writeText(details.publicKeyLine)}
          >
            <Icon name="copy" />
            Copy public key
          </button>
          <button
            type="button"
            className="btn btn-compact"
            onClick={() => window.deployHub.sshKeys.openFolder(selected.id)}
          >
            <Icon name="folder" />
            Open folder
          </button>
          <button type="button" className="btn btn-danger btn-compact" onClick={onDelete}>
            <Icon name="trash" />
            Delete
          </button>
        </div>
      </header>
      {details ? (
        <>
          <div className="ssh-readonly-block">
            <div className="row row-between ssh-readonly-label-row">
              <span className="ssh-readonly-label">Public key fingerprint</span>
              <button
                type="button"
                className="btn btn-ghost btn-compact"
                onClick={() => navigator.clipboard.writeText(details.fingerprintDisplay)}
              >
                Copy
              </button>
            </div>
            <input
              id={fingerprintFieldId}
              className="ssh-readonly-field"
              readOnly
              data-tooltip={details.fingerprintDisplay}
              value={details.fingerprintDisplay}
            />
          </div>
          <div className="ssh-readonly-block">
            <div className="row row-between ssh-readonly-label-row">
              <span className="ssh-readonly-label">Public key (authorized_keys)</span>
              <button
                type="button"
                className="btn btn-ghost btn-compact"
                onClick={() => navigator.clipboard.writeText(details.publicKeyLine)}
              >
                Copy
              </button>
            </div>
            <textarea
              id={publicKeyFieldId}
              className="ssh-readonly-field"
              readOnly
              rows={3}
              value={details.publicKeyLine}
            />
          </div>
        </>
      ) : (
        <p className="field-hint" role="status">
          Loading key details…
        </p>
      )}
      <dl className="meta-dl">
        <div>
          <dt>Projects</dt>
          <dd>{selected.projects.length ? selected.projects.join(', ') : '—'}</dd>
        </div>
        <div>
          <dt>Last test</dt>
          <dd>
            {selected.lastTestAt
              ? `${selected.lastTestStatus} (${selected.lastTestHost})`
              : '—'}
          </dd>
        </div>
        <div>
          <dt>Key file</dt>
          <dd>{selected.keyAvailable ? 'Present' : 'Missing file'}</dd>
        </div>
        <div>
          <dt>Private key path</dt>
          <dd className="meta-dl-mono tooltip-host" data-tooltip={selected.privateKeyPath}>
            <span className="truncate">{selected.privateKeyPath}</span>
          </dd>
        </div>
      </dl>
      <TrustedHostsPanel onLog={onLog} />
    </article>
  )
})