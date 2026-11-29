import { z } from 'zod'

export const backupKeepSchema = z.number().int().min(1).max(20).optional()

export const settingsBackupFieldsSchema = z.object({
  backupRoot: z.string().min(1).optional().nullable(),
  backupKeep: backupKeepSchema
})

export const backupsListRequestSchema = z.object({
  projectId: z.string().min(1),
  environmentId: z.string().min(1),
  targetId: z.string().min(1)
})

export const backupsOpenFolderRequestSchema = z.object({
  projectId: z.string().min(1),
  environmentId: z.string().min(1),
  targetId: z.string().min(1),
  backupId: z.string().regex(/^\d{8}-\d{6}(-\d+)?$/)
})

export function parseBackupKeep(raw: unknown, fallback = 3): number {
  const n = backupKeepSchema.parse(raw ?? fallback)
  return n ?? fallback
}