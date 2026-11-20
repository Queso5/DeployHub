import { useCallback, useEffect, useId, useState } from 'react'
import type { SshKeyAlgorithm } from '@shared/types'
import { Modal, ModalActions } from './Modal'
import { Spinner } from './Spinner'
import { TrustedHostsPanel } from './TrustedHostsPanel'

type KeyRow = {
  id: string
  name: string
  algorithm: SshKeyAlgorithm
  privateKeyPath: string
  publicKeyPath: string
  projects: string[]
  passphraseProtected: boolean
  keyAvailable: boolean
  lastTestAt?: string | null
  lastTestStatus?: string | null
  lastTestHost?: string | null
}

type TestResult = {
  status: string
  host: string
  port: number
  username: string
  fingerprintRaw: string | null
  fingerprintDisplay: string | null
  hostKeyAlgorithm: string | null
  trustStatus: string
  remoteUser: string | null
  durationMs: number
  errorMessage: string | null
}

export function SshKeysPage({ onLog }: { onLog: (line: string) => void }) {
  const [keys, setKeys] = useState<KeyRow[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [generateOpen, setGenerateOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [testOpen, setTestOpen] = useState(false)
  const [details, setDetails] = useState<{
    publicKeyLine: string
    fingerprintDisplay: string
  } | null>(null)
  const detailFpId = useId()
  const detailPubId = useId()

  const refresh = useCallback(async () => {
    const r = await window.deployHub.sshKeys.list()
    setKeys(r.keys as KeyRow[])
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const selected = keys.find((k) => k.id === selectedId) ?? null

  const loadDetails = async (id: string) => {
    try {
      const d = await window.deployHub.sshKeys.getDetails(id)
      setDetails({ publicKeyLine: d.publicKeyLine, fingerprintDisplay: d.fingerprintDisplay })
    } catch (ex) {
      onLog('✖ ' + (ex as Error).message)
      setDetails(null)
    }
  }

  useEffect(() => {
    if (selectedId) loadDetails(selectedId)
    else setDetails(null)
  }, [selectedId])

  const onKeyListNavigate = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!keys.length) return
    const idx = keys.findIndex((k) => k.id === selectedId)
    let next = idx >= 0 ? idx : 0
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      next = Math.min(keys.length - 1, idx < 0 ? 0 : idx + 1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      next = Math.max(0, idx <= 0 ? 0 : idx - 1)
    } else if (e.key === 'Home') {
      e.preventDefault()
      next = 0
    } else if (e.key === 'End') {
      e.preventDefault()
      next = keys.length - 1
    } else {
      return
    }
    setSelectedId(keys[next].id)
  }

  return (
    <>
      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={() => setGenerateOpen(true)}>
          Generate new key
        </button>
        <button type="button" className="btn" onClick={() => setImportOpen(true)}>
          Import existing key
        </button>
        <button type="button" className="btn" disabled={!selected} onClick={() => setTestOpen(true)}>
          Test connection
        </button>
      </div>

      <div className="cards">
      <div className="ssh-key-layout">
        <div
          className="ssh-key-list"
          role="listbox"
          aria-label="SSH keys"
          tabIndex={keys.length ? 0 : -1}
          onKeyDown={onKeyListNavigate}
        >
          {keys.length === 0 && (
            <p className="empty-state">No SSH keys yet. Generate or import one to get started.</p>
          )}
          {keys.map((k) => (
            <div
              key={k.id}
              id={`ssh-key-option-${k.id}`}
              className={`card ssh-key-card${k.id === selectedId ? ' selected' : ''}`}
              role="option"
              aria-selected={k.id === selectedId}
              onClick={() => setSelectedId(k.id)}
            >
              <div className="card-title" title={k.name}>
                {k.name}
              </div>
              <div
                className="card-path"
                title={`${k.algorithm === 'ed25519' ? 'Ed25519' : 'RSA 4096'} · ${k.privateKeyPath}`}
              >
                {k.algorithm === 'ed25519' ? 'Ed25519' : 'RSA 4096'} · {k.privateKeyPath}
              </div>
              <div className="ssh-key-meta">
                <span>{k.passphraseProtected ? 'Protected' : 'Not protected'}</span>
                <span>{k.keyAvailable ? 'Available' : 'Missing file'}</span>
                {k.projects.length > 0 && <span>{k.projects.length} project(s)</span>}
                {k.lastTestAt && (
                  <span>
                    Last test: {k.lastTestStatus} ({k.lastTestHost})
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {selected && (
          <div className="card ssh-key-detail">
            <h3 title={selected.name}>{selected.name}</h3>
            <p className="card-path" title={selected.privateKeyPath}>
              {selected.privateKeyPath}
            </p>
            <p>Projects: {selected.projects.length ? selected.projects.join(', ') : '—'}</p>
            {details && (
              <div className="form-grid">
                <label htmlFor={detailFpId}>
                  Public key fingerprint
                  <input
                    id={detailFpId}
                    readOnly
                    title={details.fingerprintDisplay}
                    value={details.fingerprintDisplay}
                  />
                </label>
                <label htmlFor={detailPubId}>
                  Public key (authorized_keys)
                  <textarea id={detailPubId} readOnly rows={3} value={details.publicKeyLine} />
                </label>
                <div className="card-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => navigator.clipboard.writeText(details.publicKeyLine)}
                  >
                    Copy public key
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => window.deployHub.sshKeys.openFolder(selected.id)}
                  >
                    Open key folder
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={async () => {
                      if (!confirm(`Remove SSH key "${selected.name}"?`)) return
                      try {
                        await window.deployHub.sshKeys.delete(selected.id, true)
                        onLog(`Removed key "${selected.name}".`)
                        setSelectedId(null)
                        await refresh()
                      } catch (ex) {
                        onLog('✖ ' + (ex as Error).message)
                      }
                    }}
                  >
                    Delete key
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <TrustedHostsPanel onLog={onLog} />
      </div>

      {generateOpen && (
        <GenerateKeyModal
          onClose={() => setGenerateOpen(false)}
          onDone={async (msg) => {
            onLog(msg)
            setGenerateOpen(false)
            await refresh()
          }}
        />
      )}
      {importOpen && (
        <ImportKeyModal
          onClose={() => setImportOpen(false)}
          onDone={async (msg) => {
            onLog(msg)
            setImportOpen(false)
            await refresh()
          }}
        />
      )}
      {testOpen && selected && (
        <TestConnectionModal
          keyId={selected.id}
          keyName={selected.name}
          onClose={() => setTestOpen(false)}
          onLog={onLog}
          onDone={() => {
            setTestOpen(false)
            refresh()
          }}
        />
      )}
    </>
  )
}

function GenerateKeyModal({
  onClose,
  onDone
}: {
  onClose: () => void
  onDone: (msg: string) => void
}) {
  const [name, setName] = useState('')
  const [algorithm, setAlgorithm] = useState<SshKeyAlgorithm>('ed25519')
  const [comment, setComment] = useState('')
  const [pass, setPass] = useState('')
  const [confirm, setConfirm] = useState('')
  const [savePass, setSavePass] = useState(true)
  const [showPass, setShowPass] = useState(false)
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState<{
    publicKeyLine: string
    fingerprintDisplay: string
    privatePath: string
    publicPath: string
  } | null>(null)
  const idName = useId()
  const idAlgorithm = useId()
  const idComment = useId()
  const idPass = useId()
  const idConfirm = useId()
  const idSavePass = useId()

  const submit = async () => {
    if (!name.trim()) return
    if (pass && pass !== confirm) {
      alert('Passphrases do not match.')
      return
    }
    setBusy(true)
    try {
      const r = await window.deployHub.sshKeys.generate({
        name: name.trim(),
        algorithm,
        comment: comment.trim() || name.trim(),
        passphrase: pass || undefined,
        savePassphrase: savePass && !!pass
      })
      setSuccess({
        publicKeyLine: r.publicKeyLine,
        fingerprintDisplay: r.fingerprintDisplay,
        privatePath: r.key.privateKeyPath,
        publicPath: r.key.publicKeyPath
      })
    } catch (ex) {
      alert((ex as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Generate SSH key" onClose={onClose} wide dismissible={!busy}>
      {!success ? (
        <>
          <div className="form-grid">
            <label htmlFor={idName}>
              Key name *
              <input
                id={idName}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ABStart Production"
              />
            </label>
            <label htmlFor={idAlgorithm}>
              Algorithm
              <select id={idAlgorithm} value={algorithm} onChange={(e) => setAlgorithm(e.target.value as SshKeyAlgorithm)}>
                <option value="ed25519">Ed25519 (recommended)</option>
                <option value="rsa4096">RSA 4096-bit</option>
              </select>
            </label>
            <label htmlFor={idComment}>
              Comment (optional)
              <input id={idComment} value={comment} onChange={(e) => setComment(e.target.value)} />
            </label>
            <label htmlFor={idPass}>
              Passphrase (recommended)
              <div className="row">
                <input
                  id={idPass}
                  className="row-grow"
                  type={showPass ? 'text' : 'password'}
                  value={pass}
                  onChange={(e) => setPass(e.target.value)}
                />
                <button type="button" className="btn" onClick={() => setShowPass((v) => !v)}>
                  {showPass ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>
            {pass && (
              <label htmlFor={idConfirm}>
                Confirm passphrase
                <input
                  id={idConfirm}
                  type={showPass ? 'text' : 'password'}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </label>
            )}
            {pass && (
              <label className="label-check" htmlFor={idSavePass}>
                <input id={idSavePass} type="checkbox" checked={savePass} onChange={(e) => setSavePass(e.target.checked)} />
                Save passphrase securely (Electron safeStorage)
              </label>
            )}
          </div>
          <ModalActions>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={`btn btn-primary${busy ? ' is-loading' : ''}`}
              disabled={busy || !name.trim()}
              aria-busy={busy}
              onClick={submit}
            >
              {busy && <Spinner />}
              <span className="btn-label">Generate</span>
            </button>
          </ModalActions>
        </>
      ) : (
        <>
          <p className="success-text" role="status">
            Key generated successfully.
          </p>
          <p>
            <strong>Private:</strong> {success.privatePath}
            <br />
            <strong>Public:</strong> {success.publicPath}
            <br />
            <strong>Fingerprint:</strong> {success.fingerprintDisplay}
          </p>
          <textarea readOnly rows={3} value={success.publicKeyLine} />
          <ModalActions>
            <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(success.publicKeyLine)}>
              Copy public key
            </button>
            <button type="button" className="btn" onClick={() => window.deployHub.sshKeys.openFolder()}>
              Open key folder
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onDone(`SSH key "${name}" generated.`)}>
              Done
            </button>
          </ModalActions>
        </>
      )}
    </Modal>
  )
}

function ImportKeyModal({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const [path, setPath] = useState('')
  const [name, setName] = useState('')
  const [pass, setPass] = useState('')
  const [copy, setCopy] = useState(true)
  const [savePass, setSavePass] = useState(true)
  const [busy, setBusy] = useState(false)
  const [formatHint, setFormatHint] = useState('')
  const [formatHintError, setFormatHintError] = useState(false)
  const idPath = useId()
  const idName = useId()
  const idPass = useId()
  const idCopy = useId()
  const idSavePass = useId()

  const pick = async () => {
    let p: string | null = null
    try {
      p = await window.deployHub.sshKeys.openPrivateKeyFile()
    } catch (ex) {
      alert((ex as Error).message)
      return
    }
    if (p) {
      setPath(p)
      const base = p.split(/[/\\]/).pop()?.replace(/\.(ppk|pem|key)$/i, '') ?? ''
      if (!name) setName(base)
      setFormatHint('File selected — enter passphrase if needed, then click Import.')
      setFormatHintError(false)
      try {
        const v = await window.deployHub.sshKeys.validateImport(p, pass)
        if (v.ok) {
          setFormatHint(`${v.format} · ${v.algorithm} — ready to import`)
          setFormatHintError(false)
        } else if (v.error) {
          const hint = v.error.includes('puttygen')
            ? `${v.error} (Fully quit DeployHub and start it again if you recently updated the app.)`
            : v.error
          setFormatHint(hint)
          setFormatHintError(true)
        }
      } catch {
        /* import will surface errors */
      }
    }
  }

  const submit = async () => {
    if (!path || !name.trim()) return
    if (copy && !confirm('Copy this private key into the DeployHub ssh-keys folder? The original file will not be modified.')) {
      return
    }
    setBusy(true)
    try {
      await window.deployHub.sshKeys.import({
        name: name.trim(),
        sourcePath: path,
        copyIntoManagedStore: copy,
        passphrase: pass || undefined,
        savePassphrase: savePass && !!pass
      })
      onDone(`Imported SSH key "${name.trim()}".`)
    } catch (ex) {
      alert((ex as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Import SSH key" onClose={onClose} wide dismissible={!busy}>
      <div className="form-grid">
        <label htmlFor={idPath}>
          Private key file
          <div className="row">
            <input id={idPath} className="row-grow" readOnly value={path} />
            <button type="button" className="btn" onClick={pick}>
              Browse…
            </button>
          </div>
        </label>
        {formatHint && (
          <p
            className={formatHintError ? 'callout callout-danger' : 'callout callout-info'}
            role={formatHintError ? 'alert' : 'status'}
          >
            {formatHint}
          </p>
        )}
        <label htmlFor={idName}>
          Display name *
          <input id={idName} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label htmlFor={idPass}>
          Passphrase (if encrypted)
          <input id={idPass} type="password" value={pass} onChange={(e) => setPass(e.target.value)} />
        </label>
        <label className="label-check" htmlFor={idCopy}>
          <input id={idCopy} type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />
          Copy into DeployHub managed folder
        </label>
        {pass && (
          <label className="label-check" htmlFor={idSavePass}>
            <input id={idSavePass} type="checkbox" checked={savePass} onChange={(e) => setSavePass(e.target.checked)} />
            Save passphrase securely
          </label>
        )}
      </div>
      <ModalActions>
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={`btn btn-primary${busy ? ' is-loading' : ''}`}
          disabled={busy || !path || !name.trim()}
          aria-busy={busy}
          onClick={submit}
        >
          {busy && <Spinner />}
          <span className="btn-label">Import</span>
        </button>
      </ModalActions>
    </Modal>
  )
}

function TestConnectionModal({
  keyId,
  keyName,
  onClose,
  onDone,
  onLog
}: {
  keyId: string
  keyName: string
  onClose: () => void
  onDone: () => void
  onLog: (line: string) => void
}) {
  const [host, setHost] = useState('')
  const [port, setPort] = useState(22)
  const [user, setUser] = useState('hrmstest')
  const [pass, setPass] = useState('')
  const [result, setResult] = useState<TestResult | null>(null)
  const [busy, setBusy] = useState(false)
  const idHost = useId()
  const idPort = useId()
  const idUser = useId()
  const idPass = useId()

  const run = async (trustNewHost?: boolean) => {
    setBusy(true)
    setResult(null)
    try {
      const r = await window.deployHub.ssh.testConnection({
        host,
        port,
        username: user,
        sshKeyId: keyId,
        passphrase: pass || undefined,
        trustNewHost
      })
      if (r.error) {
        onLog('✖ ' + r.error)
        return
      }
      setResult(r.result as TestResult)
      if (r.result?.status === 'connected') {
        onLog(`SSH test OK for ${keyName} → ${host}:${port} as ${r.result.remoteUser}`)
      }
    } finally {
      setBusy(false)
    }
  }

  const trust = async () => {
    if (!result?.fingerprintRaw) return
    await window.deployHub.ssh.trustHost(host, port, result.fingerprintRaw)
    await run(true)
  }

  return (
    <Modal title={`Test connection — ${keyName}`} onClose={onClose} wide dismissible={!busy}>
      <div className="form-grid">
        <label htmlFor={idHost}>
          Host
          <input id={idHost} value={host} onChange={(e) => setHost(e.target.value)} placeholder="203.0.113.10" />
        </label>
        <label htmlFor={idPort}>
          Port
          <input id={idPort} type="number" value={port} onChange={(e) => setPort(Number(e.target.value))} />
        </label>
        <label htmlFor={idUser}>
          Username
          <input id={idUser} value={user} onChange={(e) => setUser(e.target.value)} />
        </label>
        <label htmlFor={idPass}>
          Key passphrase (if not saved)
          <input id={idPass} type="password" value={pass} onChange={(e) => setPass(e.target.value)} />
        </label>
      </div>
      {result && (
        <div
          className={`callout test-result status-${result.status} ${
            result.status === 'connected'
              ? 'callout-info'
              : result.status === 'host_key_unknown' || result.status === 'host_key_mismatch'
                ? 'callout-warning'
                : 'callout-danger'
          }`}
        >
          <p>
            <strong>Status:</strong> {result.status}
          </p>
          {result.fingerprintDisplay && (
            <p>
              <strong>Server fingerprint:</strong> {result.fingerprintDisplay} ({result.hostKeyAlgorithm})
            </p>
          )}
          <p>
            <strong>Trust:</strong> {result.trustStatus}
          </p>
          {result.errorMessage && <p>{result.errorMessage}</p>}
          {result.status === 'host_key_unknown' && result.fingerprintDisplay && (
            <button type="button" className="btn btn-primary" onClick={trust}>
              Trust this host and retry
            </button>
          )}
          {result.status === 'host_key_mismatch' && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={async () => {
                if (
                  !confirm(
                    'The server fingerprint changed. Only continue if you verified this change with your administrator.'
                  )
                ) {
                  return
                }
                if (!result.fingerprintRaw) return
                await window.deployHub.ssh.replaceTrustedHost(host, port, result.fingerprintRaw, true)
                await run(true)
              }}
            >
              Replace trusted fingerprint…
            </button>
          )}
        </div>
      )}
      <ModalActions>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
        <button
          type="button"
          className={`btn btn-primary${busy ? ' is-loading' : ''}`}
          disabled={busy || !host || !user}
          aria-busy={busy}
          onClick={() => run(false)}
        >
          {busy && <Spinner />}
          <span className="btn-label">Test connection</span>
        </button>
        {result?.status === 'connected' && (
          <button type="button" className="btn" onClick={onDone}>
            Done
          </button>
        )}
      </ModalActions>
    </Modal>
  )
}