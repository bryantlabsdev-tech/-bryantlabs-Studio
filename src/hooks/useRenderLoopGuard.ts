import { useRef } from 'react'

const IS_DEV = import.meta.env.DEV

/**
 * Dev-only: logs when a component re-renders excessively (possible infinite loop / React #185).
 */
export function useRenderLoopGuard(name: string, threshold = 50, windowMs = 1000) {
  const countRef = useRef(0)
  const windowStartRef = useRef(Date.now())
  const warnedRef = useRef(false)

  if (!IS_DEV) return

  const now = Date.now()
  if (now - windowStartRef.current > windowMs) {
    countRef.current = 0
    windowStartRef.current = now
    warnedRef.current = false
  }
  countRef.current += 1

  if (countRef.current >= threshold && !warnedRef.current) {
    warnedRef.current = true
    console.error(
      `[BLAI render guard] "${name}" rendered ${countRef.current}+ times in ${windowMs}ms — possible update loop (React #185)`
    )
  }
}
