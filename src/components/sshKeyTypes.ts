import type { SshKeyAlgorithm } from '@shared/types'

export type KeyRow = {
  id: string
  name: string
  algorithm: SshKeyAlgorithm
  privateKeyPath: string
  publicKeyPath: string
  projects: string[]
  passphraseProtected: boolean
  keyAvailable: boolean
  lastTestAt?: string | null
  lastTestStatus?: string | null
  lastTestHost?: string | null
}