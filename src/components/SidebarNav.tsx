import { memo } from 'react'
import { Icon, type IconName } from './Icon'

export type AppPage = 'deploy' | 'projects' | 'history' | 'settings'

const ITEMS: { id: AppPage; label: string; icon: IconName }[] = [
  { id: 'deploy', label: 'Deploy', icon: 'rocket' },
  { id: 'projects', label: 'Projects', icon: 'repo' },
  { id: 'history', label: 'History', icon: 'clock' },
  { id: 'settings', label: 'Settings', icon: 'gear' }
]

type Props = {
  page: AppPage
  onPage: (page: AppPage) => void
}

export const SidebarNav = memo(function SidebarNav({ page, onPage }: Props) {
  return (
    <nav className="sidebar-nav" aria-label="Pages">
      {ITEMS.map((item) => (
        <button
          key={item.id}
          type="button"
          className="sidebar-nav-tab"
          aria-current={page === item.id ? 'page' : undefined}
          aria-label={item.label}
          title={item.label}
          data-tooltip={item.label}
          data-tooltip-pos="top"
          onClick={() => onPage(item.id)}
        >
          <Icon name={item.icon} size={18} />
        </button>
      ))}
    </nav>
  )
})