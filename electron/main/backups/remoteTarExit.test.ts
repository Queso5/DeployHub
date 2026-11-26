import { EventEmitter } from 'events'
import { describe, expect, it } from 'vitest'
import {
  applyRemoteTarExitPolicy,
  RemoteTarExitError,
  resolveExecStreamClose
} from './remoteTarExit'
import { REMOTE_NOTHING_TO_BACKUP } from './remoteTarExit'

describe('remoteTarExit', () => {
  it('accepts exit 0', () => {
    expect(() =>
      applyRemoteTarExitPolicy({ close: { exitCode: 0 }, archiveVerified: true })
    ).not.toThrow()
  })

  it('accepts exit 1 when archive verified and warns', () => {
    const warnings: string[] = []
    expect(() =>
      applyRemoteTarExitPolicy({
        close: { exitCode: 1 },
        archiveVerified: true,
        onWarning: (m) => warnings.push(m)
      })
    ).not.toThrow()
    expect(warnings.some((w) => w.includes('code 1'))).toBe(true)
  })

  it('rejects exit 1 when archive not verified', () => {
    expect(() =>
      applyRemoteTarExitPolicy({ close: { exitCode: 1 }, archiveVerified: false })
    ).toThrow(RemoteTarExitError)
  })

  it('rejects exit 2+', () => {
    expect(() =>
      applyRemoteTarExitPolicy({ close: { exitCode: 2 }, archiveVerified: true })
    ).toThrow(/exit 2/)
  })

  it('rejects signal', () => {
    expect(() =>
      applyRemoteTarExitPolicy({
        close: { exitCode: null, signal: 'SIGTERM' },
        archiveVerified: true
      })
    ).toThrow(/SIGTERM/)
  })

  it('rejects missing exit code', () => {
    expect(() =>
      applyRemoteTarExitPolicy({ close: { exitCode: null }, archiveVerified: true })
    ).toThrow(/without an exit code/)
  })

  it('allows nothing-to-back-up code without verification', () => {
    expect(() =>
      applyRemoteTarExitPolicy({
        close: { exitCode: REMOTE_NOTHING_TO_BACKUP },
        archiveVerified: false
      })
    ).not.toThrow()
  })

  it('resolveExecStreamClose reads exit on close after exit event', async () => {
    const stream = new EventEmitter() as EventEmitter & {
      exitCode?: number | null
      readableEnded?: boolean
    }
    const p = resolveExecStreamClose(stream)
    stream.emit('exit', 1, null)
    stream.emit('close', 1)
    await expect(p).resolves.toEqual({ exitCode: 1, signal: null })
  })

  it('resolveExecStreamClose reads exit only on close', async () => {
    const stream = new EventEmitter() as EventEmitter & { exitCode?: number | null }
    const p = resolveExecStreamClose(stream)
    stream.emit('close', 0)
    await expect(p).resolves.toEqual({ exitCode: 0, signal: null })
  })
})