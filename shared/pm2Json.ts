export type Pm2ProcessInfo = {
  name: string
  status: string | null
  restartTime: number | null
  pmUptime: number | null
}

export function extractPm2JsonPayload(text: string): string {
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start < 0 || end <= start) {
    throw new Error('pm2 jlist output did not contain a JSON array.')
  }
  return text.slice(start, end + 1)
}

export function parsePm2Jlist(text: string): Pm2ProcessInfo[] {
  const payload = extractPm2JsonPayload(text)
  const raw = JSON.parse(payload) as Array<{
    name?: string
    pm2_env?: { status?: string; restart_time?: number; pm_uptime?: number }
  }>
  if (!Array.isArray(raw)) return []
  return raw.map((row) => ({
    name: row.name ?? '',
    status: row.pm2_env?.status ?? null,
    restartTime: row.pm2_env?.restart_time ?? null,
    pmUptime: row.pm2_env?.pm_uptime ?? null
  }))
}

export function findPm2Process(list: Pm2ProcessInfo[], name: string): Pm2ProcessInfo | null {
  return findPm2ProcessesByName(list, name)[0] ?? null
}

export function findPm2ProcessesByName(list: Pm2ProcessInfo[], name: string): Pm2ProcessInfo[] {
  return list.filter((p) => p.name === name)
}

export function looksCrashLooping(
  before: Pm2ProcessInfo | null,
  after: Pm2ProcessInfo | null,
  nowMs: number
): boolean {
  if (!after) return true
  if (after.status !== 'online') return true
  const uptimeMs = after.pmUptime != null ? nowMs - after.pmUptime : 0
  if (uptimeMs > 0 && uptimeMs < 3000) return true
  if (before?.restartTime != null && after.restartTime != null && after.restartTime > before.restartTime) {
    const delta = after.restartTime - before.restartTime
    if (delta > 0 && uptimeMs < 8000) return true
  }
  return false
}

export function evaluatePm2Health(
  name: string,
  beforeList: Pm2ProcessInfo[],
  afterList: Pm2ProcessInfo[],
  nowMs: number
): { ok: boolean; message: string } {
  const after = findPm2ProcessesByName(afterList, name)
  if (after.length === 0) {
    return { ok: false, message: `pm2 app "${name}" not found in pm2 jlist output.` }
  }
  const before = findPm2ProcessesByName(beforeList, name)
  const beforeRef = before[0] ?? null
  for (const inst of after) {
    if (inst.status !== 'online') {
      return {
        ok: false,
        message: `pm2 app "${name}" is not online (status: ${inst.status ?? 'unknown'}).`
      }
    }
    if (looksCrashLooping(beforeRef, inst, nowMs)) {
      return {
        ok: false,
        message: `pm2 app "${name}" appears unstable after restart (restart count or uptime).`
      }
    }
  }
  return { ok: true, message: '' }
}