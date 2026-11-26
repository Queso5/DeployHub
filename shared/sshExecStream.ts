/** Resolve ssh2 exec stream completion (exit may arrive before or after stdout ends). */
export function resolveExecStreamClose(
  stream: NodeJS.EventEmitter & { exitCode?: number | null; signal?: string | null; readableEnded?: boolean }
): Promise<{ exitCode: number | null; signal?: string | null }> {
  return new Promise((resolve) => {
    let exitCode: number | null = stream.exitCode ?? null
    let signal: string | null = stream.signal ?? null
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve({ exitCode, signal })
    }
    stream.on('exit', (code: number | null, sig?: string) => {
      exitCode = code
      signal = sig ?? null
    })
    stream.on('close', (code?: number) => {
      if (code !== undefined && exitCode === null) exitCode = code
      finish()
    })
    if (stream.readableEnded) {
      queueMicrotask(finish)
    }
  })
}