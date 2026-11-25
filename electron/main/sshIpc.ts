import { ipcMain, dialog, shell, BrowserWindow, type BaseWindow } from 'electron'
import { existsSync } from 'fs'
import type { AppSettings, SshKeyRecord } from '@shared/models'
import { loadSettingsFromDisk, saveSettingsToDisk } from '@shared/settingsStore'
import {
  generateSshKey,
  importSshKey,
  listKeySummaries,
  getKeyPublicDetails,
  validatePrivateKeyFile,
  detectKeyFileFormat,
  sshKeysDirForUi
} from '@shared/sshKeyService'
import { testSshConnection } from '@shared/sshConnectionTest'
import { loadPrivateKeyForSsh2 } from '@shared/ppkKey'
import { publicKeyOpenSshLine } from '@shared/opensshFormat'
import { projectsUsingKey } from '@shared/projectKeys'
import { hostId } from '@shared/hostKey'

type ProtectFn = (plain: string) => string | null
type UnprotectFn = (stored: string | null | undefined) => string

export function registerSshIpcHandlers(
  getWindow: () => BrowserWindow | null,
  protectPassphrase: ProtectFn,
  unprotectPassphrase: UnprotectFn
): void {
  ipcMain.handle('sshKeys:list', () => {
    const settings = loadSettingsFromDisk()
    const keys = settings.sshKeys ?? []
    const sanitized = listKeySummaries(keys, (id) => projectsUsingKey(settings, id)).map((k) => ({
      ...k,
      protectedPassphrase: k.protectedPassphrase ? '***' : null
    }))
    return { keys: sanitized, storePath: sshKeysDirForUi() }
  })

  ipcMain.handle(
    'sshKeys:generate',
    async (
      _e,
      args: {
        name: string
        algorithm: 'ed25519' | 'rsa4096'
        comment?: string
        passphrase?: string
        savePassphrase?: boolean
      }
    ) => {
      const settings = loadSettingsFromDisk()
      const existing = settings.sshKeys ?? []
      const { record, publicKeyLine, fingerprintDisplay } = generateSshKey(
        {
          name: args.name,
          algorithm: args.algorithm,
          comment: args.comment,
          passphrase: args.passphrase
        },
        existing
      )
      if (args.savePassphrase && args.passphrase) {
        record.protectedPassphrase = protectPassphrase(args.passphrase)
      }
      settings.sshKeys = [...existing, record]
      saveSettingsToDisk(settings)
      return {
        key: { ...record, protectedPassphrase: record.protectedPassphrase ? '***' : null },
        publicKeyLine,
        fingerprintDisplay
      }
    }
  )

  ipcMain.handle('dialog:openPrivateKeyFile', async () => {
    const parent = (getWindow() ?? BrowserWindow.getFocusedWindow()) as BaseWindow | null
    const opts: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: [
        { name: 'SSH private keys', extensions: ['ppk', 'pem', 'key'] },
        { name: 'All files', extensions: ['*'] }
      ]
    }
    const r = parent ? await dialog.showOpenDialog(parent, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : r.filePaths[0] ?? null
  })

  ipcMain.handle(
    'sshKeys:import',
    async (
      _e,
      args: {
        name: string
        sourcePath: string
        copyIntoManagedStore: boolean
        passphrase?: string
        savePassphrase?: boolean
      }
    ) => {
      if (!args.sourcePath || !existsSync(args.sourcePath)) {
        throw new Error('Key file not found.')
      }
      const settings = loadSettingsFromDisk()
      const existing = settings.sshKeys ?? []
      const { record, publicKeyLine, fingerprintDisplay } = await importSshKey(
        {
          name: args.name,
          sourcePath: args.sourcePath,
          copyIntoManagedStore: !!args.copyIntoManagedStore,
          passphrase: args.passphrase
        },
        existing
      )
      if (args.savePassphrase && args.passphrase) {
        record.protectedPassphrase = protectPassphrase(args.passphrase)
      }
      settings.sshKeys = [...existing, record]
      saveSettingsToDisk(settings)
      return {
        key: { ...record, protectedPassphrase: record.protectedPassphrase ? '***' : null },
        format: detectKeyFileFormat(args.sourcePath),
        publicKeyLine,
        fingerprintDisplay
      }
    }
  )

  ipcMain.handle(
    'sshKeys:validateImport',
    async (_e, args: { sourcePath: string; passphrase?: string }) => {
      if (!args.sourcePath || !existsSync(args.sourcePath)) {
        return { ok: false, error: 'Key file not found.' }
      }
      try {
        const v = await validatePrivateKeyFile(args.sourcePath, args.passphrase ?? '')
        return { ok: true, algorithm: v.algorithm, format: v.format }
      } catch (ex) {
        return { ok: false, error: (ex as Error).message }
      }
    }
  )

  ipcMain.handle('sshKeys:getDetails', async (_e, { id, tempPassphrase }: { id: string; tempPassphrase?: string }) => {
    const settings = loadSettingsFromDisk()
    const rec = settings.sshKeys?.find((k) => k.id === id)
    if (!rec) throw new Error('SSH key not found.')
    const pass =
      tempPassphrase?.trim() ||
      unprotectPassphrase(rec.protectedPassphrase) ||
      ''
    let details: ReturnType<typeof getKeyPublicDetails>
    try {
      details = getKeyPublicDetails(rec, pass)
    } catch {
      const pemOrKey = await loadPrivateKeyForSsh2(rec.privateKeyPath, pass)
      const pem = typeof pemOrKey === 'string' ? pemOrKey : pemOrKey.toString('utf8')
      const meta = publicKeyOpenSshLine(pem, pass, rec.comment || rec.name)
      details = {
        publicKeyLine: meta.line,
        fingerprintDisplay: meta.fingerprintDisplay,
        algorithm: meta.algorithm
      }
    }
    return {
      id: rec.id,
      name: rec.name,
      privateKeyPath: rec.privateKeyPath,
      publicKeyPath: rec.publicKeyPath,
      projects: projectsUsingKey(settings, id),
      passphraseProtected: !!rec.protectedPassphrase,
      keyAvailable: existsSync(rec.privateKeyPath),
      lastTestAt: rec.lastTestAt,
      lastTestStatus: rec.lastTestStatus,
      lastTestHost: rec.lastTestHost,
      ...details,
      algorithm: details?.algorithm ?? rec.algorithm
    }
  })

  ipcMain.handle('sshKeys:delete', (_e, { id, confirm }: { id: string; confirm: boolean }) => {
    if (!confirm) throw new Error('Deletion requires confirmation.')
    const settings = loadSettingsFromDisk()
    const users = projectsUsingKey(settings, id)
    if (users.length) {
      throw new Error(`Key is used by: ${users.join(', ')}. Reassign those projects first.`)
    }
    const rec = settings.sshKeys?.find((k) => k.id === id)
    settings.sshKeys = (settings.sshKeys ?? []).filter((k) => k.id !== id)
    saveSettingsToDisk(settings)
    return { ok: true, removed: rec?.name }
  })

  ipcMain.handle('sshKeys:openFolder', (_e, { id }: { id?: string }) => {
    const settings = loadSettingsFromDisk()
    if (id) {
      const rec = settings.sshKeys?.find((k) => k.id === id)
      if (rec?.privateKeyPath) {
        shell.showItemInFolder(rec.privateKeyPath)
        return true
      }
    }
    shell.openPath(sshKeysDirForUi())
    return true
  })

  ipcMain.handle(
    'sshKeys:savePassphrase',
    (_e, { id, passphrase, remove }: { id: string; passphrase?: string; remove?: boolean }) => {
      const settings = loadSettingsFromDisk()
      const keys = settings.sshKeys ?? []
      const idx = keys.findIndex((k) => k.id === id)
      if (idx < 0) throw new Error('SSH key not found.')
      if (remove) keys[idx].protectedPassphrase = null
      else if (passphrase) keys[idx].protectedPassphrase = protectPassphrase(passphrase)
      settings.sshKeys = keys
      saveSettingsToDisk(settings)
      return { ok: true }
    }
  )

  ipcMain.handle(
    'sshKeys:validatePassphrase',
    async (_e, { id, passphrase }: { id: string; passphrase: string }) => {
      const settings = loadSettingsFromDisk()
      const rec = settings.sshKeys?.find((k) => k.id === id)
      if (!rec) return { ok: false, error: 'Key not found.' }
      try {
        await validatePrivateKeyFile(rec.privateKeyPath, passphrase)
        return { ok: true }
      } catch (ex) {
        return { ok: false, error: (ex as Error).message }
      }
    }
  )

  const persistKnown = (hosts: Record<string, string>) => {
    const settings = loadSettingsFromDisk()
    settings.knownHosts = hosts
    saveSettingsToDisk(settings)
  }

  ipcMain.handle(
    'ssh:testConnection',
    async (
      _e,
      args: {
        host: string
        port: number
        username: string
        keyPath?: string
        sshKeyId?: string
        passphrase?: string
        trustNewHost?: boolean
      }
    ) => {
      const settings = loadSettingsFromDisk()
      let keyPath = args.keyPath?.trim() ?? ''
      let pass = args.passphrase ?? ''

      if (args.sshKeyId) {
        const rec = settings.sshKeys?.find((k) => k.id === args.sshKeyId)
        if (!rec) return { ok: false, result: null, error: 'SSH key not found.' }
        keyPath = rec.privateKeyPath
        if (!pass) pass = unprotectPassphrase(rec.protectedPassphrase)
      }

      if (!keyPath) {
        return { ok: false, result: null, error: 'No SSH key selected.' }
      }

      const result = await testSshConnection({
        host: args.host,
        port: args.port || 22,
        username: args.username,
        keyPath,
        passphrase: pass,
        knownHosts: { ...settings.knownHosts },
        trustNewHost: args.trustNewHost,
        onKnownHostsChanged: (hosts) => persistKnown(hosts)
      })

      if (args.sshKeyId && result.status === 'connected') {
        const keys = settings.sshKeys ?? []
        const idx = keys.findIndex((k) => k.id === args.sshKeyId)
        if (idx >= 0) {
          keys[idx].lastTestAt = new Date().toISOString()
          keys[idx].lastTestStatus = result.status
          keys[idx].lastTestHost = `${args.host}:${args.port || 22}`
          settings.sshKeys = keys
          saveSettingsToDisk(settings)
        }
      }

      return { ok: true, result }
    }
  )

  ipcMain.handle(
    'ssh:trustHost',
    (_e, { host, port, fingerprint }: { host: string; port: number; fingerprint: string }) => {
      const id = hostId(host, port || 22)
      const settings = loadSettingsFromDisk()
      if (settings.knownHosts[id] && settings.knownHosts[id] !== fingerprint) {
        throw new Error('A different fingerprint is already trusted. Use replace with confirmation.')
      }
      settings.knownHosts[id] = fingerprint
      saveSettingsToDisk(settings)
      return { ok: true, hostId: id }
    }
  )

  ipcMain.handle(
    'ssh:replaceTrustedHost',
    (_e, {
      host,
      port,
      fingerprint,
      confirm
    }: {
      host: string
      port: number
      fingerprint: string
      confirm: boolean
    }) => {
      if (!confirm) throw new Error('Replacing a trusted fingerprint requires explicit confirmation.')
      const id = hostId(host, port || 22)
      const settings = loadSettingsFromDisk()
      settings.knownHosts[id] = fingerprint
      saveSettingsToDisk(settings)
      return { ok: true, hostId: id }
    }
  )

  ipcMain.handle('ssh:getHostFingerprint', (_e, { host, port }: { host: string; port: number }) => {
    const id = hostId(host, port || 22)
    const settings = loadSettingsFromDisk()
    const fp = settings.knownHosts[id] ?? null
    return { hostId: id, fingerprintRaw: fp, fingerprintDisplay: fp ? `SHA256:${fp.replace(/=+$/, '')}` : null }
  })
}

export function sanitizeSshKeysForRenderer(settings: AppSettings): AppSettings {
  return {
    ...settings,
    sshKeys: (settings.sshKeys ?? []).map((k) => ({
      ...k,
      protectedPassphrase: k.protectedPassphrase ? '***' : null
    }))
  }
}

export function prepareSshKeysFromRenderer(incoming: AppSettings, existing: AppSettings): void {
  if (!incoming.sshKeys) return
  const merged = incoming.sshKeys.map((k) => {
    const prev = existing.sshKeys?.find((x) => x.id === k.id)
    let protectedPassphrase = prev?.protectedPassphrase ?? null
    if (k.protectedPassphrase && k.protectedPassphrase !== '***') {
      protectedPassphrase = k.protectedPassphrase
    }
    return { ...k, protectedPassphrase }
  })
  incoming.sshKeys = merged
}