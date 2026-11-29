import { describe, expect, it } from 'vitest'
import { ensureProjectEnvironments, newProjectShell } from './types'
import {
  configRelPathForNewEnvironment,
  displayNameFromConfigFile,
  environmentConfigFileName,
  isDeployConfigCandidate,
  slugifyEnvName
} from './projectEnvironments'

describe('slugifyEnvName', () => {
  it('lowercases and sanitizes', () => {
    expect(slugifyEnvName('Production')).toBe('production')
    expect(slugifyEnvName('UAT / Staging')).toBe('uat-staging')
  })
})

describe('environmentConfigFileName', () => {
  it('uses slug suffix pattern', () => {
    expect(environmentConfigFileName('uat')).toBe('uat-deploy.config.json')
    expect(environmentConfigFileName('uat', 'abc12345def06789')).toBe('uat-abc12345-deploy.config.json')
  })
})

describe('configRelPathForNewEnvironment', () => {
  it('avoids taken paths', () => {
    expect(configRelPathForNewEnvironment('UAT', 'id11111111', [])).toBe('uat-deploy.config.json')
    expect(
      configRelPathForNewEnvironment('UAT', 'id22222222', ['uat-deploy.config.json'])
    ).toBe('uat-id222222-deploy.config.json')
  })
})

describe('isDeployConfigCandidate', () => {
  it('matches legacy and slugged names', () => {
    expect(isDeployConfigCandidate('deploy.config.json')).toBe(true)
    expect(isDeployConfigCandidate('uat-deploy.config.json')).toBe(true)
    expect(isDeployConfigCandidate('package.json')).toBe(false)
  })
})

describe('ensureProjectEnvironments', () => {
  it('preserves an explicit empty environments array', () => {
    const p = newProjectShell()
    expect(p.environments).toEqual([])
    expect(ensureProjectEnvironments(p).environments).toEqual([])
  })
})

describe('displayNameFromConfigFile', () => {
  it('derives labels from filenames', () => {
    expect(displayNameFromConfigFile('deploy.config.json')).toBe('Default')
    expect(displayNameFromConfigFile('uat-deploy.config.json')).toBe('uat')
    expect(displayNameFromConfigFile('production-deploy.config.json')).toBe('production')
    expect(displayNameFromConfigFile('my-uat-deploy.config.json')).toBe('my-uat')
  })
})