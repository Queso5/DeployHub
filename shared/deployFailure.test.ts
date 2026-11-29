import { describe, expect, it } from 'vitest'
import { isDependenciesLiveUntouched } from './deployFailure'
import { installSwapAsideReady } from './deploySwapScripts'

describe('installSwapAsideReady', () => {
  it('detects swap completion marker from install stderr', () => {
    expect(installSwapAsideReady('ASIDE_READY:/var/www/app/.deployhub-prev\n')).toBe(true)
    expect(installSwapAsideReady('install failed\n')).toBe(false)
  })
})

describe('isDependenciesLiveUntouched', () => {
  it('detects staging npm failure message', () => {
    expect(
      isDependenciesLiveUntouched('dependency install failed; live version untouched')
    ).toBe(true)
    expect(isDependenciesLiveUntouched('Remote command failed (exit 1): unrelated')).toBe(false)
  })
})