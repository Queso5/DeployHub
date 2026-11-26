import { describe, expect, it } from 'vitest'
import { isDependenciesLiveUntouched } from './deployFailure'

describe('isDependenciesLiveUntouched', () => {
  it('detects staging npm failure message', () => {
    expect(
      isDependenciesLiveUntouched('dependency install failed; live version untouched')
    ).toBe(true)
    expect(isDependenciesLiveUntouched('Remote command failed (exit 1): unrelated')).toBe(false)
  })
})