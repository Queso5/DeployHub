import { readdirSync } from 'fs'
import { join } from 'path'
import { assertSafeFolderName } from './deployRemoteScripts'
import type { FrontendItem, FrontendRemoteLayout } from './types'
import type { InstallSwapItem } from './deploySwapScripts'

export function effectiveFrontendRemoteLayout(f: FrontendItem): FrontendRemoteLayout {
  return f.remoteLayout ?? 'nested'
}

export type FrontendDistManifest = {
  items: InstallSwapItem[]
  archiveDirs: string[]
  archiveFiles: string[]
  swapNames: string[]
}

/** Top-level entries to swap when remoteLayout is flat (excludes preserveRemote). */
export function listFrontendDistManifest(distPath: string, preserveRemote: readonly string[]): FrontendDistManifest {
  const skip = new Set(preserveRemote)
  const items: InstallSwapItem[] = []
  const archiveDirs: string[] = []
  const archiveFiles: string[] = []

  let entries: { name: string; isDir: boolean }[]
  try {
    entries = readdirSync(distPath, { withFileTypes: true }).map((d) => ({
      name: d.name,
      isDir: d.isDirectory()
    }))
  } catch (ex) {
    const err = ex as NodeJS.ErrnoException
    if (err.code === 'ENOENT') {
      throw new Error(`Dist folder not found: ${distPath}`)
    }
    throw ex
  }

  for (const { name, isDir } of entries) {
    if (name === '.' || name === '..') continue
    if (skip.has(name)) continue
    assertSafeFolderName(name, 'dist entry', distPath)
    const kind = isDir ? 'dir' : 'file'
    items.push({ name, kind })
    if (isDir) archiveDirs.push(name)
    else archiveFiles.push(name)
  }

  items.sort((a, b) => a.name.localeCompare(b.name))

  if (!items.length) {
    throw new Error(
      `No deployable files under ${distPath} (after preserveRemote). Check the build or preserveRemote list.`
    )
  }

  return {
    items,
    archiveDirs: [...archiveDirs].sort(),
    archiveFiles: [...archiveFiles].sort(),
    swapNames: items.map((i) => i.name)
  }
}

export function validateFrontendLayoutConfig(f: FrontendItem): void {
  const layout = effectiveFrontendRemoteLayout(f)
  if (layout === 'nested' && f.preserveRemote?.length) {
    throw new Error(
      `'${f.local}' preserveRemote is only used with remoteLayout "flat"; remove it or set remoteLayout to "flat".`
    )
  }
}