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

  if (hosts.length === 0) {
    return (
      <div className="card trusted-hosts">
        <h3 className="trusted-hosts-title">Trusted servers</h3>
        <p className="empty-state">
          No saved SSH host fingerprints. They are added on first deploy or when you trust a host in Test connection.
        </p>
      </div>
    )
  }

  return (
    <div className="card trusted-hosts">
      <div className="row">
        <h3 className="trusted-hosts-title row-grow">Trusted servers</h3>
        <button type="button" className="btn" onClick={() => window.deployHub.settings.openInEditor()}>
          Open settings.json
        </button>
      </div>
      <p className="field-hint text-sm">
        If you see “Server fingerprint CHANGED”, the server key no longer matches what is saved here. Remove the entry
        for that host, then connect again.
      </p>
      <ul className="trusted-host-list">
        {hosts.map((h) => (
          <li key={h.hostId}>
            <div>
              <strong>{h.hostId}</strong>
              <div className="card-path card-path-wrap" title={h.fingerprintDisplay}>
                {h.fingerprintDisplay}
              </div>
            </div>
            <button type="button" className="btn btn-danger" onClick={() => remove(h.hostId)}>
              Forget
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}