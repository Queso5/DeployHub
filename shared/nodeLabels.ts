export const systemPathChoice = ''

export function describeSelection(selectedVersion?: string | null): string {
  if (!selectedVersion?.trim()) return 'system PATH'
  let v = selectedVersion.trim()
  if (v.toLowerCase().startsWith('v')) v = v.slice(1)
  return v
}

export function nodeVersionLabel(versionKey: string): string {
  return versionKey ? versionKey : 'System PATH (default)'
}