import { useCallback, useEffect, useState } from 'react'

type TrustedHost = {
  hostId: string
  fingerprintRaw: string
  fingerprintDisplay: string
}

export function TrustedHostsPanel({ onLog }: { onLog: (line: string) => void }) {
  const [hosts, setHosts] = useState<TrustedHost[]>([])

  const refresh = useCallback(async () => {
    const list = await window.deployHub.settings.knownHosts()
    setHosts(list)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const remove = async (hostId: string) => {
    if (
      !confirm(
        `Remove trusted fingerprint for ${hostId}?\n\nDeploy will save a new fingerprint on the next successful connection (or use Test connection to verify first).`
      )
    ) {
      return
    }
    try {
      await window.deployHub.settings.removeKnownHost(hostId, true)
      onLog(`Removed trusted host entry: ${hostId}`)
      await refresh()
    } catch (ex) {
      onLog('✖ ' + (ex as Error).message)
    }
  }

  const openSettings = () => window.deployHub.settings.openInEditor()

  return (
    <section className="trusted-hosts-section" aria-labelledby="trusted-hosts-heading">
      <div className="trusted-hosts-header">
        <h3 id="trusted-hosts-heading" className="trusted-hosts-title">
          Trusted servers
        </h3>
        <button type="button" className="btn btn-compact" onClick={openSettings}>
          Open settings.json
        </button>
      </div>
      <p className="field-hint text-sm">
        App-wide SSH host fingerprints (shared across all keys and projects). Added on first deploy or when you trust a
        host in Test connection.
      </p>
      {hosts.length === 0 ? (
        <p className="text-muted text-sm">No saved fingerprints yet.</p>
      ) : (
        <>
          <p className="field-hint text-sm">
            If you see “Server fingerprint CHANGED”, remove the entry for that host, then connect again.
          </p>
          <ul className="trusted-host-table">
            {hosts.map((h) => (
              <li key={h.hostId}>
                <span className="trusted-host-cell">
                  <strong>{h.hostId}</strong>
                </span>
                <span className="trusted-host-cell trusted-host-fp" title={h.fingerprintDisplay}>
                  {h.fingerprintDisplay}
                </span>
                <button type="button" className="btn btn-danger btn-compact" onClick={() => remove(h.hostId)}>
                  Forget
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}