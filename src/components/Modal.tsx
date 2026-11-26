import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function flattenChildren(children: ReactNode): ReactNode[] {
  const nodes: ReactNode[] = []
  Children.forEach(children, (child) => {
    if (isValidElement(child) && child.type === Fragment) {
      Children.forEach((child.props as { children?: ReactNode }).children, (nested) => nodes.push(nested))
    } else {
      nodes.push(child)
    }
  })
  return nodes
}

export function ModalActions({ children }: { children: ReactNode }) {
  return <div className="modal-actions">{children}</div>
}

type ModalProps = {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  closeOnBackdrop?: boolean
  dismissible?: boolean
  closing?: boolean
  initialFocusRef?: RefObject<HTMLElement | null>
}

export function Modal({
  title,
  onClose,
  children,
  wide,
  closeOnBackdrop = true,
  dismissible = true,
  closing = false,
  initialFocusRef
}: ModalProps) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  const flat = flattenChildren(children)
  const actionNodes = flat.filter(
    (child): child is ReactElement<typeof ModalActions> =>
      isValidElement(child) && child.type === ModalActions
  )
  const bodyNodes = flat.filter((child) => !isValidElement(child) || child.type !== ModalActions)

  useEffect(() => {
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const focusTarget = () => {
      const root = dialogRef.current
      if (!root) return
      if (initialFocusRef?.current) {
        initialFocusRef.current.focus()
        return
      }
      const focusables = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
      const first = focusables[0]
      if (first) first.focus()
    }
    const focusTimer = requestAnimationFrame(focusTarget)

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dismissible) {
          e.preventDefault()
          onClose()
        }
        return
      }
      if (e.key !== 'Tab' || !dialogRef.current) return

      const focusables = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      )
      if (!focusables.length) return

      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement as HTMLElement | null

      if (e.shiftKey) {
        if (active === first || !dialogRef.current.contains(active)) {
          e.preventDefault()
          last.focus()
        }
      } else if (active === last) {
        e.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)

    return () => {
      cancelAnimationFrame(focusTimer)
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = prevOverflow
      const restore = restoreFocusRef.current
      if (restore?.isConnected) restore.focus()
    }
  }, [dismissible, initialFocusRef, onClose])

  const panelClass = `modal${wide ? ' modal-wide' : ''}`
  const exitState = closing ? 'closing' : 'open'

  return createPortal(
    <div
      className="modal-backdrop"
      data-state={exitState}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        if (closeOnBackdrop && dismissible) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className={panelClass}
        data-state={exitState}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
        </div>
        <div className="modal-body">{bodyNodes}</div>
        {actionNodes}
      </div>
    </div>,
    document.body
  )
}