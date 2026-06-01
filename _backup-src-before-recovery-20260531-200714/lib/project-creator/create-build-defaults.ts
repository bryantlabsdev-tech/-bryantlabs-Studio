const PARENT_KEY = 'blai:last-parent-folder'

export function getLastParentFolder(): string {
  try {
    return localStorage.getItem(PARENT_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveLastParentFolder(path: string): void {
  try {
    localStorage.setItem(PARENT_KEY, path)
  } catch {
    /* ignore */
  }
}

/** Suggested parent path label for macOS (user still confirms in picker). */
export function suggestedParentFolderHint(): string {
  const last = getLastParentFolder()
  if (last) return last
  return '~/Desktop/APPS'
}
