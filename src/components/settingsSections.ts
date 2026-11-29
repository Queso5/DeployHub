export type SettingsSectionId = 'general' | 'ssh'

export const SETTINGS_SECTIONS: {
  id: SettingsSectionId
  title: string
  subtitle: string
}[] = [
  { id: 'general', title: 'General', subtitle: 'Backups, email, trusted hosts' },
  { id: 'ssh', title: 'SSH', subtitle: 'Generate, import, and test keys' }
]