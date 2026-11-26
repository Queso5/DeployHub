/** Maps deploy error messages to history / notification stage labels. */
export function deployFailedStageFromError(message: string): 'Dependencies' | 'Health check' | null {
  if (message.includes('Health check failed')) return 'Health check'
  if (message.includes('Dependencies:') || message.includes('Dependencies install failed')) {
    return 'Dependencies'
  }
  return null
}