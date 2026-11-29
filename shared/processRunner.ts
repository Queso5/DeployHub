import { spawn, spawnSync, type ChildProcess } from 'child_process'
import { delimiter } from 'path'
import { stripAnsi } from './ansi'

const DEPLOY_CANCELLED = 'Deploy cancelled by user.'

let activeCancellableChild: ChildProcess | null = null

export function killActiveDeployChildProcess(): void {
  if (!activeCancellableChild) return
  killProcessTree(activeCancellableChild)
}

function killProcessTree(proc: ChildProcess): void {
  const pid = proc.pid
  if (pid == null) {
    try {
      proc.kill()
    } catch {
      /* ignore */
    }
    return
  }
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
  } else {
    try {
      proc.kill('SIGTERM')
    } catch {
      /* ignore */
    }
  }
}

export async function runProcess(
  file: string,
  args: string | string[],
  workDir: string,
  log?: (line: string) => void,
  prependPath?: string | null,
  abortSignal?: AbortSignal
): Promise<{ code: number; output: string }> {
  const argList = Array.isArray(args) ? args : [args]

  if (abortSignal?.aborted) {
    throw new Error(DEPLOY_CANCELLED)
  }

  return new Promise((resolve, reject) => {
    const psi = spawn(file, argList, {
      cwd: workDir,
      shell: false,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        ...(prependPath
          ? { PATH: `${prependPath}${delimiter}${process.env.PATH ?? ''}` }
          : {})
      }
    })

    let settled = false
    const tracked = Boolean(abortSignal)
    if (tracked) {
      activeCancellableChild = psi
    }

    const chunks: string[] = []
    const onData = (data: Buffer) => {
      const text = data.toString('utf8')
      chunks.push(text)
      for (const line of text.split(/\r?\n/)) {
        const clean = stripAnsi(line)
        if (clean.length > 0) log?.(clean)
      }
    }

    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      abortSignal?.removeEventListener('abort', onAbort)
      if (tracked && activeCancellableChild === psi) activeCancellableChild = null
      fn()
    }

    const onAbort = () => {
      killProcessTree(psi)
      finish(() => reject(new Error(DEPLOY_CANCELLED)))
    }

    psi.stdout?.on('data', onData)
    psi.stderr?.on('data', onData)

    psi.on('error', (err) => {
      finish(() =>
        reject(new Error(`Could not start '${file}': ${err.message}. Is it installed and on PATH?`))
      )
    })

    psi.on('close', (code) => {
      if (abortSignal?.aborted) {
        finish(() => reject(new Error(DEPLOY_CANCELLED)))
        return
      }
      finish(() => resolve({ code: code ?? 1, output: chunks.join('') }))
    })

    abortSignal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Windows: run `npm run build` via cmd.exe /c */
export async function runNpmBuild(
  buildCmd: string,
  workDir: string,
  log?: (line: string) => void,
  prependPath?: string | null,
  abortSignal?: AbortSignal
): Promise<{ code: number; output: string }> {
  return runProcess('cmd.exe', ['/c', buildCmd], workDir, log, prependPath, abortSignal)
}