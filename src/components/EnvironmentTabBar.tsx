import { useEffect, useRef, useState } from 'react'
import type { ProjectEnvironment } from '@shared/types'

type Props = {
  environments: ProjectEnvironment[]
  selectedId: string
  /** If true, the + button and rename/remove controls are hidden (read-only, deploy-tab mode). */
  readOnly?: boolean
  onSelect: (id: string) => void
  onAdd?: () => void
  onRename?: (id: string, name: string) => void
  onRemove?: (id: string) => void
}

export function EnvironmentTabBar({
  environments,
  selectedId,
  readOnly = false,
  onSelect,
  onAdd,
  onRename,
  onRemove
}: Props) {
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (renamingId !== null) renameInputRef.current?.select()
  }, [renamingId])

  const startRename = (env: ProjectEnvironment) => {
    if (readOnly) return
    setRenamingId(env.id)
    setRenameValue(env.name)
  }

  const commitRename = (id: string) => {
    const name = renameValue.trim()
    if (name && onRename) onRename(id, name)
    setRenamingId(null)
  }

  const cancelRename = () => setRenamingId(null)

  return (
    <div className="env-tab-bar" role="tablist" aria-label="Environments">
      {environments.map((env) => {
        const isSelected = env.id === selectedId
        const isRenaming = renamingId === env.id

        return (
          <div key={env.id} className={`env-tab${isSelected ? ' env-tab-selected' : ''}`}>
            {isRenaming ? (
              <input
                ref={renameInputRef}
                className="env-tab-rename-input"
                value={renameValue}
                aria-label={`Rename environment ${env.name}`}
                onChange={(e) => setRenameValue(e.target.value)}
                onBlur={() => commitRename(env.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename(env.id)
                  if (e.key === 'Escape') cancelRename()
                }}
              />
            ) : (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className="env-tab-btn"
                  onClick={() => onSelect(env.id)}
                  onDoubleClick={(e) => {
                    e.preventDefault()
                    startRename(env)
                  }}
                  title={readOnly ? env.name : `${env.name} — double-click or pencil to rename`}
                >
                  {env.name}
                </button>
                {!readOnly && isSelected && !isRenaming && (
                  <button
                    type="button"
                    className="env-tab-rename"
                    aria-label={`Rename ${env.name}`}
                    title="Rename environment"
                    onClick={(e) => {
                      e.stopPropagation()
                      startRename(env)
                    }}
                  >
                    <svg
                      className="env-tab-rename-icon"
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      aria-hidden="true"
                    >
                      <path
                        fill="currentColor"
                        d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61a1.751 1.751 0 0 1-.639.439l-3.156.883a.75.75 0 0 1-.927-.928l.884-3.155a1.75 1.75 0 0 1 .439-.654l8.61-8.611Z"
                      />
                      <path fill="currentColor" d="m9.354 3.146 3.5 3.5-.708.708-3.5-3.5.708-.708Z" />
                    </svg>
                  </button>
                )}
                {!readOnly && isSelected && !isRenaming && environments.length > 1 && (
                  <button
                    type="button"
                    className="env-tab-remove"
                    aria-label={`Remove environment ${env.name}`}
                    title={`Remove ${env.name}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (onRemove) onRemove(env.id)
                    }}
                  >
                    ×
                  </button>
                )}
              </>
            )}
          </div>
        )
      })}
      {!readOnly && (
        <button
          type="button"
          className="env-tab-add"
          aria-label="Add environment"
          title="Add environment"
          onClick={() => onAdd?.()}
        >
          +
        </button>
      )}
    </div>
  )
}
