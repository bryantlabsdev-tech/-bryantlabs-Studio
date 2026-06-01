import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

export type PreviewDomInspectFn = (opts: {
  previewUrl?: string | null
  timeoutMs?: number
}) => Promise<PreviewDomSnapshot>

const inspectors = new Map<string, PreviewDomInspectFn>()

/** Register a live webview inspector (fast path when Preview panel is mounted). */
export function registerPreviewDomInspector(
  projectId: string,
  fn: PreviewDomInspectFn
): () => void {
  inspectors.set(projectId, fn)
  return () => {
    if (inspectors.get(projectId) === fn) inspectors.delete(projectId)
  }
}

export function getPreviewDomInspector(projectId: string): PreviewDomInspectFn | undefined {
  return inspectors.get(projectId)
}
