import type { BackendItem, FrontendItem } from './types'
import type { TargetBackupContext } from './deployRunServices'

export function targetIdForFrontend(f: FrontendItem): string {
  return `frontend:${f.local}`
}

export function targetIdForBackend(b: BackendItem): string {
  return `backend:${b.local}`
}

export function plannedItemsForFrontend(f: FrontendItem, swapNames?: readonly string[]): string[] {
  if (swapNames?.length) {
    return [...new Set([...swapNames, '.deployhub-version'])]
  }
  const items = [f.distFolder, '.deployhub-version']
  return [...new Set(items)]
}

export function plannedItemsForBackend(b: BackendItem, rootFiles: readonly string[]): string[] {
  return [...new Set([b.sourceFolder, ...rootFiles, '.deployhub-version'])]
}

export function buildBackupContextForFrontend(
  f: FrontendItem,
  swapNames?: readonly string[]
): TargetBackupContext {
  const remoteRoot = f.remotePath.replace(/\/+$/, '')
  return {
    targetId: targetIdForFrontend(f),
    label: `frontend ${f.local}`,
    remoteRoot,
    kind: 'frontend',
    plannedItems: plannedItemsForFrontend(f, swapNames)
  }
}

export function buildBackupContextForBackend(b: BackendItem, rootFiles: readonly string[]): TargetBackupContext {
  const remoteRoot = b.remotePath.replace(/\/+$/, '')
  return {
    targetId: targetIdForBackend(b),
    label: `backend ${b.local}`,
    remoteRoot,
    kind: 'backend',
    plannedItems: plannedItemsForBackend(b, rootFiles)
  }
}