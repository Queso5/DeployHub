const rx = /\x1B\[[0-9;?]*[ -/]*[@-~]|\x1B\][^\x07]*\x07|\x1B[()][A-Za-z0-9]/g

export function stripAnsi(s: string): string {
  return s.replace(rx, '')
}