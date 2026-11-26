export type BranchCacheEntry = {
  branches: string[]
  current: string
  fetchedAt: number
}

const store = new Map<string, BranchCacheEntry>()

export function getBranchCache(projectPath: string): BranchCacheEntry | undefined {
  const key = projectPath.trim()
  if (!key) return undefined
  return store.get(key)
}

export function setBranchCache(
  projectPath: string,
  branches: string[],
  current: string
): void {
  const key = projectPath.trim()
  if (!key) return
  store.set(key, { branches, current, fetchedAt: Date.now() })
}

export function clearBranchCache(projectPath: string): void {
  const key = projectPath.trim()
  if (!key) return
  store.delete(key)
}

/** Same branch default as ProjectDeployCard (git current vs first). */
export function pickDefaultBranch(branches: string[], current: string): string {
  return branches.includes(current) ? current : branches[0] ?? ''
}