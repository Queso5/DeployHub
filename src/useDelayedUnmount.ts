import { useEffect, useRef, useState } from 'react'

/** Matches `--dur-fast` in styles.css */
export const EXIT_DUR_FAST_MS = 120

/** Matches `--dur-slow` in styles.css */
export const EXIT_DUR_SLOW_MS = 220

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useDelayedUnmount(
  open: boolean,
  ms: number
): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open)
  const [closing, setClosing] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    if (open) {
      if (timerRef.current !== undefined) {
        clearTimeout(timerRef.current)
        timerRef.current = undefined
      }
      setMounted(true)
      setClosing(false)
      return
    }

    if (prefersReducedMotion()) {
      setMounted(false)
      setClosing(false)
      return
    }

    setMounted((isMounted) => {
      if (!isMounted) return false
      setClosing(true)
      timerRef.current = setTimeout(() => {
        setMounted(false)
        setClosing(false)
        timerRef.current = undefined
      }, ms)
      return true
    })

    return () => {
      if (timerRef.current !== undefined) {
        clearTimeout(timerRef.current)
        timerRef.current = undefined
      }
    }
  }, [open, ms])

  return { mounted, closing }
}