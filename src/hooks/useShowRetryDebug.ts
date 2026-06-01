import { useCallback, useEffect, useState } from 'react'

const KEY = 'bl-show-retry-debug'

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/** Toggle internal edit retry state in tool stream cards. */
export function useShowRetryDebug() {
  const [show, setShow] = useState(load)

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) setShow(load())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const toggle = useCallback(() => {
    setShow((prev) => {
      const next = !prev
      try {
        localStorage.setItem(KEY, next ? '1' : '0')
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  return { showRetryDebug: show, toggleRetryDebug: toggle }
}
