import { readFileSync } from 'fs'
import { parseDeployConfigJson } from './types'

export function loadDeployConfig(path: string) {
  const text = readFileSync(path, 'utf8')
  const cfg = parseDeployConfigJson(text)
  if (!cfg.host) throw new Error('deploy.config.json is empty.')
  return cfg
}