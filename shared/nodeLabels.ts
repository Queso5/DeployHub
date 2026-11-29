export const systemPathChoice = ''

export function describeSelection(
  selectedVersion?: string | null,
  pathVersion?: string | null
): string {
  if (selectedVersion?.trim()) {
    let v = selectedVersion.trim()
    if (v.toLowerCase().startsWith('v')) v = v.slice(1)
    return v
  }
  const pv = pathVersion?.trim()
  if (pv) {
    let v = pv
    if (v.toLowerCase().startsWith('v')) v = v.slice(1)
    return `system PATH (v${v})`
  }
  return 'system PATH'
}

export function nodeVersionLabel(versionKey: string, pathVersion?: string | null): string {
  if (versionKey) return versionKey
  const pv = pathVersion?.trim()
  if (pv) {
    let v = pv
    if (v.toLowerCase().startsWith('v')) v = v.slice(1)
    return `System PATH (v${v})`
  }
  return 'System PATH (default)'
}