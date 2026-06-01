const STORAGE_KEY = 'blai:cursor-build-mode'

/** When true, describe → plan → patch → apply → verify without stopping for review. */
export function isCursorBuildMode(): boolean {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === '0' || v === 'false') return false
    return true
  } catch {
    return true
  }
}

export function setCursorBuildMode(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    /* ignore */
  }
}
