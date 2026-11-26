import { describe, expect, it } from 'vitest'
import { deployFailedStageFromError } from './deployStage'

describe('deployFailedStageFromError', () => {
  it('labels dependency failures', () => {
    expect(
      deployFailedStageFromError(
        `Dependencies install failed for 'api': live version untouched.`
      )
    ).toBe('Dependencies')
    expect(
      deployFailedStageFromError(
        `Dependencies: package.json/lock changed or node_modules missing for 'api'`
      )
    ).toBe('Dependencies')
  })

  it('labels health check failures', () => {
    expect(deployFailedStageFromError('Health check failed for app: pm2 crashed')).toBe(
      'Health check'
    )
  })
})