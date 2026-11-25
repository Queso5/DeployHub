import { describe, expect, it } from 'vitest'
import { extractPm2JsonPayload, findPm2Process, looksCrashLooping, parsePm2Jlist } from './pm2Json'

const FIXTURE_ONLINE = `pm2plus: something
[{"name":"api","pm2_env":{"status":"online","restart_time":3,"pm_uptime":1999900000}}]`

describe('parsePm2Jlist', () => {
  it('parses noisy output', () => {
    const list = parsePm2Jlist(FIXTURE_ONLINE)
    expect(list).toHaveLength(1)
    expect(list[0]?.status).toBe('online')
  })

  it('detects crash loop', () => {
    const before = findPm2Process(parsePm2Jlist(FIXTURE_ONLINE), 'api')
    const after = parsePm2Jlist(
      '[{"name":"api","pm2_env":{"status":"online","restart_time":5,"pm_uptime":' +
        (Date.now() - 500) +
        '}}]'
    )[0]!
    expect(looksCrashLooping(before, after, Date.now())).toBe(true)
  })

  it('extracts json from errored fixture', () => {
    const text = 'warn: noise\n[{"name":"x","pm2_env":{"status":"errored"}}]\n'
    expect(extractPm2JsonPayload(text)).toContain('"errored"')
  })
})