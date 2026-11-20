import { spawn } from 'child_process'
import { delimiter } from 'path'
import { stripAnsi } from './ansi'

export async function runProcess(
  file: string,
  args: string | string[],
  workDir: string,
  log?: (line: string) => void,
  prependPath?: string | null
): Promise<{ code: number; output: string }> {
  const argList = Array.isArray(args) ? args : [args]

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

    const chunks: string[] = []
    const onData = (data: Buffer) => {
      const text = data.toString('utf8')
      chunks.push(text)
      for (const line of text.split(/\r?\n/)) {
        const clean = stripAnsi(line)
        if (clean.length > 0) log?.(clean)
      }
    }

    psi.stdout?.on('data', onData)
    psi.stderr?.on('data', onData)

    psi.on('error', (err) => {
      reject(new Error(`Could not start '${file}': ${err.message}. Is it installed and on PATH?`))
    })

    psi.on('close', (code) => {
      resolve({ code: code ?? 1, output: chunks.join('') })
    })
  })
}

/** Windows: run `npm run build` via cmd.exe /c */
export async function runNpmBuild(
  buildCmd: string,
  workDir: string,
  log?: (line: string) => void,
  prependPath?: string | null
): Promise<{ code: number; output: string }> {
  return runProcess('cmd.exe', ['/c', buildCmd], workDir, log, prependPath)
}