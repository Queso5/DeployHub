import { runProcess } from './processRunner'

const fetchTimeoutMs = 12_000

export async function getBranches(dir: string): Promise<{ branches: string[]; current: string }> {
  try {
    const fetch = runProcess('git', ['fetch', '--all', '--prune'], dir)
    const raced = await Promise.race([
      fetch.then(() => true),
      new Promise<boolean>((r) => setTimeout(() => r(false), fetchTimeoutMs))
    ])
    if (raced) await fetch.catch(() => {})
  } catch {
    /* offline */
  }
  return listBranches(dir)
}

async function listBranches(dir: string): Promise<{ branches: string[]; current: string }> {
  const { code, output } = await runProcess('git', ['branch', '-a', '--format=%(refname:short)'], dir)
  if (code !== 0) throw new Error(`git branch failed: ${output.trim()}`)

  const branches = output
    .split('\n')
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length > 0 &&
        !l.startsWith('(') &&
        l !== 'origin' &&
        !l.endsWith('/HEAD')
    )
    .map((l) => (l.startsWith('origin/') ? l.slice('origin/'.length) : l))
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort()

  const { output: cur } = await runProcess('git', ['rev-parse', '--abbrev-ref', 'HEAD'], dir)
  return { branches, current: cur.trim() }
}

export async function isDirty(dir: string): Promise<boolean> {
  const { output } = await runProcess('git', ['status', '--porcelain'], dir)
  return output.trim().length > 0
}

export async function checkoutAndPull(
  dir: string,
  branch: string,
  log: (line: string) => void,
  abortSignal?: AbortSignal
): Promise<void> {
  log(`▶ git checkout ${branch}`)
  const { code: c1 } = await runProcess('git', ['checkout', branch], dir, log, null, abortSignal)
  if (c1 !== 0) throw new Error('git checkout failed.')

  log('▶ git pull')
  const { code: c2 } = await runProcess('git', ['pull', '--ff-only'], dir, log, null, abortSignal)
  if (c2 !== 0) {
    throw new Error('git pull failed (local and remote branches may have diverged).')
  }
}