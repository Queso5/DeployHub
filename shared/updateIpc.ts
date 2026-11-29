export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'notAvailable'
  | 'downloading'
  | 'ready'
  | 'error'

export type UpdateStateEvent =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | {
      phase: 'available'
      currentVersion: string
      version: string
      releaseNotes: string
    }
  | { phase: 'notAvailable'; currentVersion: string }
  | { phase: 'downloading'; version?: string; percent: number }
  | { phase: 'ready'; version: string; releaseNotes: string }
  | { phase: 'error'; message: string }