import { z } from 'zod'

export const deployBackupConfigSchema = z.object({
  enabled: z.boolean().optional(),
  keep: z.number().int().min(1).max(20).optional()
})

export type DeployBackupConfig = z.infer<typeof deployBackupConfigSchema>

export function parseDeployBackupConfig(raw: unknown): DeployBackupConfig {
  const parsed = deployBackupConfigSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error('deploy.config.json: "backup" must be { "enabled"?: boolean, "keep"?: 1–20 }.')
  }
  return parsed.data
}

export function effectiveBackupEnabled(cfg: DeployBackupConfig | undefined): boolean {
  return cfg?.enabled !== false
}

export function effectiveBackupKeep(cfg: DeployBackupConfig | undefined, settingsKeep?: number): number {
  const fromCfg = cfg?.keep
  if (fromCfg !== undefined) return fromCfg
  if (settingsKeep !== undefined && settingsKeep >= 1 && settingsKeep <= 20) return settingsKeep
  return 3
}