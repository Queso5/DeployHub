import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import type { AppSettings } from '@shared/types'
import { SettingsGeneralPanel } from './SettingsGeneralTab'
import { SshKeysPage } from './SshKeysPage'
import { SETTINGS_SECTIONS, type SettingsSectionId } from './settingsSections'
import { DetailEmpty, DetailPane, ListPane, ListRow, SplitView } from './SplitView'
import { Icon } from './Icon'

const SECTION_KEY = 'deployhub.settings.section'

function readStoredSection(): SettingsSectionId {
  try {
    const raw = localStorage.getItem(SECTION_KEY)
    if (raw === 'general' || raw === 'ssh') return raw
  } catch {
    /* ignore */
  }
  return 'general'
}

type Props = {
  settings: AppSettings
  onSave: (next: AppSettings) => Promise<void>
  onReloadSettings: () => Promise<void>
  onLog: (line: string) => void
  listWidth: number
  sidebarNav?: ReactNode
  output?: ReactNode
  outputStyle?: CSSProperties
  layoutResizing?: boolean
  onListWidthChange: (w: number) => void
  onResizing?: (active: boolean) => void
  onListWidthCommit?: (w: number) => void
}

export function SettingsPage({
  settings,
  onSave,
  onReloadSettings,
  onLog,
  listWidth,
  sidebarNav,
  output,
  outputStyle,
  layoutResizing,
  onListWidthChange,
  onResizing,
  onListWidthCommit
}: Props) {
  const [sectionId, setSectionId] = useState<SettingsSectionId>(readStoredSection)

  useEffect(() => {
    try {
      localStorage.setItem(SECTION_KEY, sectionId)
    } catch {
      /* ignore */
    }
  }, [sectionId])

  const sectionOptionIds = useMemo(() => SETTINGS_SECTIONS.map((s) => s.id), [])

  const selectSection = useCallback((id: string) => {
    if (id === 'general' || id === 'ssh') setSectionId(id)
  }, [])

  return (
    <SplitView
      listWidth={listWidth}
      sidebarNav={sidebarNav}
      output={output}
      outputStyle={outputStyle}
      layoutResizing={layoutResizing}
      onListWidthChange={onListWidthChange}
      onResizing={onResizing}
      onListWidthCommit={onListWidthCommit}
      list={
        <ListPane
          ariaLabel="Settings"
          selectedId={sectionId}
          optionIds={sectionOptionIds}
          onSelect={selectSection}
        >
          {SETTINGS_SECTIONS.map((s) => (
            <ListRow
              key={s.id}
              id={s.id}
              selected={s.id === sectionId}
              title={s.title}
              subtitle={s.subtitle}
              onSelectId={selectSection}
            />
          ))}
        </ListPane>
      }
      detail={
        <DetailPane>
          {sectionId === 'general' ? (
            <SettingsGeneralPanel
              settings={settings}
              onSave={onSave}
              onReloadSettings={onReloadSettings}
              onLog={onLog}
            />
          ) : sectionId === 'ssh' ? (
            <SshKeysPage onLog={onLog} embedded />
          ) : (
            <DetailEmpty>
              <Icon name="gear" size={32} className="empty-state-icon" />
              <p>Select a settings category.</p>
            </DetailEmpty>
          )}
        </DetailPane>
      }
    />
  )
}