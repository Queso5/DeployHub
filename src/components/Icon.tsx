import {
  AlertIcon,
  CheckCircleFillIcon,
  ClockIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  FileDirectoryIcon,
  GearIcon,
  GitBranchIcon,
  InfoIcon,
  KeyIcon,
  LockIcon,
  PlusIcon,
  RepoIcon,
  RocketIcon,
  ServerIcon,
  StopIcon,
  SyncIcon,
  TerminalIcon,
  TrashIcon,
  XCircleFillIcon,
  XIcon
} from '@primer/octicons-react'

const ICONS = {
  refresh: SyncIcon,
  'chevron-down': ChevronDownIcon,
  close: XIcon,
  'alert-triangle': AlertIcon,
  info: InfoIcon,
  success: CheckCircleFillIcon,
  error: XCircleFillIcon,
  key: KeyIcon,
  server: ServerIcon,
  folder: FileDirectoryIcon,
  gear: GearIcon,
  rocket: RocketIcon,
  trash: TrashIcon,
  plus: PlusIcon,
  copy: CopyIcon,
  download: DownloadIcon,
  lock: LockIcon,
  'git-branch': GitBranchIcon,
  stop: StopIcon,
  terminal: TerminalIcon,
  repo: RepoIcon,
  clock: ClockIcon
} as const

export type IconName = keyof typeof ICONS

type IconProps = {
  name: IconName
  size?: number
  className?: string
  /** When set, icon is exposed to assistive tech instead of aria-hidden */
  label?: string
}

export function Icon({ name, size = 16, className, label }: IconProps) {
  const Component = ICONS[name]
  const classes = className ? `icon ${className}` : 'icon'
  return (
    <Component
      className={classes}
      size={size}
      aria-hidden={label ? undefined : true}
      aria-label={label}
    />
  )
}