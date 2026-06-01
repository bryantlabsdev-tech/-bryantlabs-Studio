import type { StateCreator } from 'zustand'

const IS_DEV = import.meta.env.DEV
const WINDOW_MS = 1000
const THRESHOLD = 40

type Write<T> = (partial: T | Partial<T> | ((state: T) => T | Partial<T>), replace?: boolean) => void

/** Dev-only: log store names that update too frequently (passive effect loops). */
export function withDevSetLogger<T extends object>(
  name: string,
  creator: StateCreator<T, [], []>
): StateCreator<T, [], []> {
  if (!IS_DEV) return creator

  let count = 0
  let windowStart = Date.now()
  let warned = false

  return (set, get, api) => {
    const loggedSet: Write<T> = (partial, replace) => {
      const now = Date.now()
      if (now - windowStart > WINDOW_MS) {
        count = 0
        windowStart = now
        warned = false
      }
      count += 1
      if (count >= THRESHOLD && !warned) {
        warned = true
        console.error(
          `[BLAI store guard] "${name}" set() called ${count}+ times in ${WINDOW_MS}ms — check useEffect → store loops`
        )
      }
      if (replace === true) {
        set(partial as T | ((state: T) => T), true)
      } else {
        set(partial as T | Partial<T> | ((state: T) => T | Partial<T>))
      }
    }
    return creator(loggedSet, get, api)
  }
}
