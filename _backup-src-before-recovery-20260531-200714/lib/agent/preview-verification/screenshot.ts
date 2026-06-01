import { getElectronAPI } from '@/lib/electron/api'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

export async function capturePreviewScreenshot(opts: {
  projectId: string
  previewUrl?: string | null
  timeoutMs?: number
}): Promise<{ ok: boolean; pngBase64?: string; unavailableReason?: string; note?: string }> {
  const api = getElectronAPI() as any
  const fn = api?.capturePreviewScreenshot
  if (typeof fn !== 'function') {
    return {
      ok: false,
      unavailableReason: 'Screenshot bridge not implemented (electron API).',
      note: 'This function is a stub for future visual verification.',
    }
  }

  try {
    return (await fn(opts.projectId, opts.previewUrl ?? null, { timeoutMs: opts.timeoutMs ?? 12_000 })) as {
      ok: boolean
      pngBase64?: string
      note?: string
      error?: string
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Screenshot capture failed'
    return { ok: false, unavailableReason: msg, note: 'This is a stub for future visual verification.' }
  }
}

export type { PreviewDomSnapshot }

