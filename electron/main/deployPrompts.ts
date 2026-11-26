import { BrowserWindow, dialog } from 'electron'
import type { LegacyCleanupOffer } from '@shared/deployRunServices'

const BACKUP_PROMPT_MS = 5 * 60 * 1000

function focusedWindow(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
}

export function promptBackupFailure(error: string, targetLabel: string): Promise<'continue' | 'cancel'> {
  const win = focusedWindow()
  const detail = `Target: ${targetLabel}\n\n${error}\n\nContinue without a local backup? The server aside is then the only safety net for this deploy.`

  const opts = {
    type: 'warning' as const,
    title: 'Backup failed',
    message: 'Could not download a local backup before deploy.',
    detail,
    buttons: ['Continue without backup', 'Cancel deploy'],
    defaultId: 1,
    cancelId: 1
  }
  const box = (): Promise<'continue' | 'cancel'> =>
    (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts)).then(({ response }) =>
      response === 0 ? 'continue' : 'cancel'
    )

  return Promise.race([
    box(),
    new Promise<'cancel'>((resolve) => setTimeout(() => resolve('cancel'), BACKUP_PROMPT_MS))
  ])
}

export function promptLegacyCleanup(offer: LegacyCleanupOffer): Promise<'delete' | 'keep'> {
  const win = focusedWindow()
  const mb = Math.round(offer.items.reduce((s, i) => s + i.bytes, 0) / (1024 * 1024))
  const names = offer.items.map((i) => i.name).join(', ')
  const opts = {
    type: 'question' as const,
    title: 'Remove old server copies?',
    message: `Free about ${mb} MB on the server by deleting legacy .old items?`,
    detail: `${offer.targetLabel}: ${names}`,
    buttons: ['Delete', 'Keep'],
    defaultId: 1,
    cancelId: 1
  }
  return (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts)).then(({ response }) =>
    response === 0 ? 'delete' : 'keep'
  )
}