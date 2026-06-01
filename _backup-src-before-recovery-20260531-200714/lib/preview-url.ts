/** Vite is switching ports — wait for the final Local: line. */
export function isVitePortRetryLine(line: string): boolean {
  const t = line.replace(/\x1b\[[0-9;]*m/g, '').toLowerCase()
  return (
    /port\s+\d+\s+is in use/i.test(t) ||
    /trying another one/i.test(t) ||
    /another port/i.test(t)
  )
}

/**
 * Preview URL shown in toolbar / browser — never a stale guessed port while dev server runs.
 */
export function resolveActivePreviewUrl(opts: {
  runtimePreviewUrl?: string | null
  storedPreviewUrl: string
  processAlive: boolean
  devServerStarting: boolean
}): string {
  if (opts.runtimePreviewUrl) return opts.runtimePreviewUrl
  if (opts.processAlive || opts.devServerStarting) return ''
  return opts.storedPreviewUrl
}

/** URL safe to open externally — must be detected and reachable. */
export function resolveOpenPreviewUrl(opts: {
  displayUrl: string
  previewReachable: boolean
}): string | null {
  if (!opts.displayUrl || !opts.previewReachable) return null
  return opts.displayUrl
}
