/** Shallow compare string arrays (order-sensitive). */
export function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

export function relatedFilesEqual(
  a: readonly { path: string; reason: string }[],
  b: readonly { path: string; reason: string }[]
): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].path !== b[i].path || a[i].reason !== b[i].reason) return false
  }
  return true
}
