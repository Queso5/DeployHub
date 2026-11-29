import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { SshKeyAlgorithm } from '@shared/types'
import { Icon } from './Icon'
import { Modal, ModalActions } from './Modal'
import { Spinner } from './Spinner'
import { SshKeyDetail } from './SshKeyDetail'
import type { KeyRow } from './sshKeyTypes'
import { DetailEmpty, DetailPane, ListPane, ListRow, SplitView } from './SplitView'
import { LIST_PANE_MAX, LIST_PANE_MIN } from './ManualResizeCol'
import { EXIT_DUR_FAST_MS, useDelayedUnmount } from '../useDelayedUnmount'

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

function keyAlgorithmLabel(algorithm: SshKeyAlgorithm): string {
  return algorithm === 'ed25519' ? 'Ed25519' : 'RSA 4096'
}

function keySubtitle(k: KeyRow): string {
  const short = k.privateKeyPath.split(/[/\\]/).pop() || k.privateKeyPath
  return `${keyAlgorithmLabel(k.algorithm)} · ${short}`
}

type SshKeysPageProps = {
  onLog: (line: string) => void
  /** Nested inside Settings detail pane (no bottom nav / output). */
  embedded?: boolean
  listWidth?: number
  sidebarNav?: ReactNode
  output?: ReactNode
  outputStyle?: CSSProperties
  layoutResizing?: boolean
  onListWidthChange?: (w: number) => void
  onResizing?: (active: boolean) => void
  onListWidthCommit?: (w: number) => void
}

const EMBED_LIST_DEFAULT = 220

export function SshKeysPage({
  onLog,
  embedded = false,
  listWidth: listWidthProp,
  sidebarNav,
  output,
  outputStyle,
  layoutResizing: layoutResizingProp,
  onListWidthChange: onListWidthChangeProp,
  onResizing: onResizingProp,
  onListWidthCommit
}: SshKeysPageProps) {
  const [embedListWidth, setEmbedListWidth] = useState(EMBED_LIST_DEFAULT)
  const [embedResizing, setEmbedResizing] = useState(false)

  const listWidth = embedded ? embedListWidth : (listWidthProp ?? EMBED_LIST_DEFAULT)
  const layoutResizing = embedded ? embedResizing : (layoutResizingProp ?? false)
  const onListWidthChange = embedded ? setEmbedListWidth : onListWidthChangeProp
  const onResizing = embedded ? setEmbedResizing : onResizingProp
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
    setKeys(r.keys as unknown as KeyRow[])
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const selected = keys.find((k) => k.id === selectedId) ?? null

  useEffect(() => {
    let cancelled = false
    if (!selectedId) {
      setDetails(null)
      return
    }
    void (async () => {
      try {
        const d = await window.deployHub.sshKeys.getDetails(selectedId)
        if (cancelled) return
        setDetails({ publicKeyLine: d.publicKeyLine, fingerprintDisplay: d.fingerprintDisplay })
      } catch (ex) {
        if (cancelled) return
        onLog('✖ ' + (ex as Error).message)
        setDetails(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId, onLog])

  const deleteSelected = useCallback(async () => {
    if (!selected) return
    if (!confirm(`Remove SSH key "${selected.name}"?`)) return
    try {
      await window.deployHub.sshKeys.delete(selected.id, true)
      onLog(`Removed key "${selected.name}".`)
      setSelectedId(null)
      await refresh()
    } catch (ex) {
      onLog('✖ ' + (ex as Error).message)
    }
  }, [onLog, refresh, selected])

  const openTestModal = useCallback(() => setTestOpen(true), [])
  const listOptionIds = keys.map((k) => k.id)

  const { mounted: generateMounted, closing: generateClosing } = useDelayedUnmount(generateOpen, EXIT_DUR_FAST_MS)
  const { mounted: importMounted, closing: importClosing } = useDelayedUnmount(importOpen, EXIT_DUR_FAST_MS)
  const { mounted: testMounted, closing: testClosing } = useDelayedUnmount(testOpen, EXIT_DUR_FAST_MS)
  const testModalPayloadRef = useRef({ keyId: '', keyName: '' })
  if (testOpen && selected) {
    testModalPayloadRef.current = { keyId: selected.id, keyName: selected.name }
  }

  const split = (
      <SplitView
        listWidth={listWidth}
        sidebarNav={embedded ? undefined : sidebarNav}
        output={embedded ? undefined : output}
        outputStyle={embedded ? undefined : outputStyle}
        layoutResizing={layoutResizing}
        onListWidthChange={onListWidthChange ?? (() => {})}
        onResizing={onResizing}
        onListWidthCommit={
          embedded
            ? (w) => setEmbedListWidth(Math.min(LIST_PANE_MAX, Math.max(LIST_PANE_MIN, w)))
            : onListWidthCommit
        }
        list={
          <ListPane
            ariaLabel="SSH keys"
            selectedId={selectedId}
            optionIds={listOptionIds}
            onSelect={setSelectedId}
            header={
              <div className="list-pane-header-row">
                <button type="button" className="btn btn-primary btn-compact" onClick={() => setGenerateOpen(true)}>
                  <Icon name="key" />
                  Generate
                </button>
                <button type="button" className="btn btn-compact" onClick={() => setImportOpen(true)}>
                  <Icon name="download" />
                  Import
                </button>
              </div>
            }
          >
            {keys.length === 0 && (
              <div className="empty-state">
                <Icon name="key" size={32} className="empty-state-icon" />
                <p>No SSH keys yet. Generate or import one to get started.</p>
              </div>
            )}
            {keys.map((k) => (
              <ListRow
                key={k.id}
                id={k.id}
                selected={k.id === selectedId}
                title={k.name}
                subtitle={keySubtitle(k)}
                onSelectId={setSelectedId}
                trailing={
                  k.passphraseProtected ? (
                    <span className="list-row-badge" data-tooltip="Passphrase protected">
                      <Icon name="lock" />
                      Protected
                    </span>
                  ) : undefined
                }
              />
            ))}
          </ListPane>
        }
        detail={
          <DetailPane>
            {selected ? (
              <SshKeyDetail
                key={selected.id}
                selected={selected}
                details={details}
                fingerprintFieldId={detailFpId}
                publicKeyFieldId={detailPubId}
                onTest={openTestModal}
                onDelete={deleteSelected}
              />
            ) : keys.length === 0 ? (
              <DetailEmpty>
                <Icon name="key" size={32} className="empty-state-icon" />
                <div className="detail-empty-actions">
                  <button type="button" className="btn btn-primary" onClick={() => setGenerateOpen(true)}>
                    <Icon name="key" />
                    Generate
                  </button>
                  <button type="button" className="btn" onClick={() => setImportOpen(true)}>
                    <Icon name="download" />
                    Import
                  </button>
                </div>
              </DetailEmpty>
            ) : (
              <DetailEmpty>
                <Icon name="key" size={32} className="empty-state-icon" />
                <p>Select an SSH key.</p>
              </DetailEmpty>
            )}
          </DetailPane>
        }
      />
  )

  return (
    <>
      {embedded ? <div className="settings-ssh-embedded">{split}</div> : split}

      {generateMounted && (
        <GenerateKeyModal
          closing={generateClosing}
          onClose={() => setGenerateOpen(false)}
          onDone={async (msg) => {
            onLog(msg)
            setGenerateOpen(false)
            await refresh()
          }}
        />
      )}
      {importMounted && (
        <ImportKeyModal
          closing={importClosing}
          onClose={() => setImportOpen(false)}
          onDone={async (msg) => {
            onLog(msg)
            setImportOpen(false)
            await refresh()
          }}
        />
      )}
      {testMounted && (
        <TestConnectionModal
          closing={testClosing}
          keyId={testModalPayloadRef.current.keyId}
          keyName={testModalPayloadRef.current.keyName}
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
  onDone,
  closing
}: {
  onClose: () => void
  onDone: (msg: string) => void
  closing?: boolean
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
    <Modal title="Generate SSH key" onClose={onClose} wide dismissible={!busy} closing={closing}>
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
              <div className="field-chevron-wrap">
                <select
                  id={idAlgorithm}
                  className="field"
                  value={algorithm}
                  onChange={(e) => setAlgorithm(e.target.value as SshKeyAlgorithm)}
                >
                  <option value="ed25519">Ed25519 (recommended)</option>
                  <option value="rsa4096">RSA 4096-bit</option>
                </select>
              </div>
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

function ImportKeyModal({
  onClose,
  onDone,
  closing
}: {
  onClose: () => void
  onDone: (msg: string) => void
  closing?: boolean
}) {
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
    <Modal title="Import SSH key" onClose={onClose} wide dismissible={!busy} closing={closing}>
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
            className={`callout callout-with-icon ${formatHintError ? 'callout-danger' : 'callout-info'}`}
            role={formatHintError ? 'alert' : 'status'}
          >
            <Icon
              name={formatHintError ? 'error' : 'info'}
              className={`callout-icon ${formatHintError ? 'callout-icon-error' : 'callout-icon-info'}`}
            />
            <span>{formatHint}</span>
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
  onLog,
  closing
}: {
  keyId: string
  keyName: string
  onClose: () => void
  onDone: () => void
  onLog: (line: string) => void
  closing?: boolean
}) {
  const [host, setHost] = useState('')
  const [port, setPort] = useState(22)
  const [user, setUser] = useState('')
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
    <Modal title={`Test connection — ${keyName}`} onClose={onClose} wide dismissible={!busy} closing={closing}>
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
      {result &&
        (() => {
          const isConnected = result.status === 'connected'
          const isHostKeyIssue =
            result.status === 'host_key_unknown' || result.status === 'host_key_mismatch'
          const toneClass = isConnected
            ? 'callout-info'
            : isHostKeyIssue
              ? 'callout-warning'
              : 'callout-danger'
          const iconName = isConnected ? 'success' : isHostKeyIssue ? 'alert-triangle' : 'error'
          const iconClass = isConnected
            ? 'callout-icon-success'
            : isHostKeyIssue
              ? 'callout-icon-warning'
              : 'callout-icon-error'
          return (
        <div className={`callout test-result callout-with-icon status-${result.status} ${toneClass}`}>
          <Icon name={iconName} className={`callout-icon ${iconClass}`} />
          <div className="callout-body">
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
        </div>
          )
        })()}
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