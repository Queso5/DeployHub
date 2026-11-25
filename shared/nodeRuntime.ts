import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  renameSync
} from 'fs'
import { join } from 'path'
import { pipeline } from 'stream/promises'
import { arch, homedir, tmpdir } from 'os'

export const systemPathChoice = ''

export const installRoot = join(
  process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'),
  'DeployHub',
  'node'
)

const versionRx = /^\d+\.\d+\.\d+$/

export function normalizeVersion(version: string): string {
  let v = version.trim()
  if (v.toLowerCase().startsWith('v')) v = v.slice(1)
  return v
}

export function isValidVersion(version: string): boolean {
  return versionRx.test(normalizeVersion(version))
}

export function listInstalledVersions(): string[] {
  if (!existsSync(installRoot)) return []
  return readdirSync(installRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((n) => existsSync(join(installRoot, n, 'node.exe')))
    .sort(compareVersionKeysDesc)
}

export function getBinDirectory(selectedVersion?: string | null): string | null {
  if (!selectedVersion?.trim()) return null
  const ver = normalizeVersion(selectedVersion)
  const dir = join(installRoot, ver)
  return existsSync(join(dir, 'node.exe')) ? dir : null
}

export function describeSelection(selectedVersion?: string | null): string {
  const dir = getBinDirectory(selectedVersion)
  if (!dir) return 'system PATH'
  return normalizeVersion(selectedVersion!)
}

function windowsArchiveSuffix(): string {
  return arch() === 'arm64' ? 'win-arm64' : 'win-x64'
}

export async function downloadAndInstallNode(
  version: string,
  log?: (line: string) => void
): Promise<string> {
  const ver = normalizeVersion(version)
  if (!isValidVersion(ver)) throw new Error('Version must look like 20.18.0.')

  const targetDir = join(installRoot, ver)
  if (existsSync(join(targetDir, 'node.exe'))) {
    log?.(`Node ${ver} is already installed.`)
    return ver
  }

  mkdirSync(installRoot, { recursive: true })
  const archSuffix = windowsArchiveSuffix()
  const zipName = `node-v${ver}-${archSuffix}.zip`
  const url = `https://nodejs.org/dist/v${ver}/${zipName}`
  const zipPath = join(tmpdir(), `deployhub_node_${Date.now()}.zip`)

  log?.(`↓ Downloading Node ${ver} (${archSuffix})…`)
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(
      `Could not download Node ${ver} (${response.status}). Check the version on nodejs.org.`
    )
  }

  const body = response.body
  if (!body) throw new Error('Empty download response')
  await pipeline(body as unknown as NodeJS.ReadableStream, createWriteStream(zipPath))

  const extractRoot = join(tmpdir(), `deployhub_node_extract_${Date.now()}`)
  mkdirSync(extractRoot, { recursive: true })

  try {
    const AdmZip = (await import('adm-zip')).default
    const zip = new AdmZip(zipPath)
    zip.extractAllTo(extractRoot, true)

    const inner = findNodeExeDir(extractRoot)
    if (!inner) throw new Error('Downloaded archive did not contain node.exe.')
    if (existsSync(targetDir)) rmSync(targetDir, { recursive: true, force: true })
    renameSync(inner, targetDir)
    log?.(`✔ Node ${ver} installed.`)
  } finally {
    try {
      rmSync(zipPath, { force: true })
    } catch {
      /* ignore */
    }
    try {
      rmSync(extractRoot, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }

  return ver
}

function findNodeExeDir(root: string): string | null {
  for (const name of readdirSync(root)) {
    const full = join(root, name)
    if (existsSync(join(full, 'node.exe'))) return full
    const sub = findNodeExeDir(full)
    if (sub) return sub
  }
  return null
}

function compareVersionKeysDesc(a: string, b: string): number {
  return compareVersionKeys(b).localeCompare(compareVersionKeys(a))
}

function compareVersionKeys(v: string): string {
  return v
    .split('.')
    .map((n) => n.padStart(8, '0'))
    .join('.')
}