import { z } from 'zod'

export const backupKindSchema = z.enum(['deploy', 'pre-rollback'])

export const backupMetaSchema = z.object({
  projectId: z.string().min(1),
  targetId: z.string().min(1),
  timestamp: z.string().datetime(),
  host: z.string(),
  remotePath: z.string(),
  items: z.array(z.string()),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  deployId: z.string().optional(),
  replacedBy: z.string().optional(),
  previousCommit: z.string().optional(),
  kind: backupKindSchema,
  verified: z.boolean().optional(),
  excludedSecretPatterns: z.array(z.string()).optional()
})

export type BackupMeta = z.infer<typeof backupMetaSchema>

export type { BackupListItem } from '@shared/backupTypes'