import {
  buildLayoutMetricsFromElementProbes,
  enrichPreviewDomLayout,
  parseMetricsCollectionErrors,
} from '@/lib/agent/preview-verification/calculator-dom-metrics'
import { PREVIEW_DOM_INSPECT_SCRIPT } from '@/lib/agent/preview-verification/dom-inspect-script'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import type { MetricsCollectionError } from '@/lib/agent/preview-verification/calculator-dom-metrics'
import { getElectronAPI } from '@/lib/electron/api'
import { getPreviewDomInspector } from '@/lib/preview/preview-dom-registry'
import { isElectronDesktop } from '@/lib/platform'

function emptySnapshot(
  previewUrl: string | null | undefined,
  reason: string
): PreviewDomSnapshot {
  return {
    ok: false,
    visibleText: [],
    buttons: [],
    inputs: [],
    classCounts: {},
    url: previewUrl ?? null,
    unavailableReason: reason,
  }
}

function parseInspectPayload(raw: unknown, url: string | null): PreviewDomSnapshot {
  let data: Record<string, unknown> | null = null
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return emptySnapshot(url, 'Invalid DOM inspect payload')
    }
  } else if (raw && typeof raw === 'object') {
    data = raw as Record<string, unknown>
  }
  if (!data) return emptySnapshot(url, 'Empty DOM inspect payload')

  const elementMetrics =
    (data.elementMetrics as PreviewDomSnapshot['elementMetrics']) ?? null
  const metricsCollectionErrors = parseMetricsCollectionErrors(
    data.metricsCollectionErrors
  )
  const primaryError = data.metricsCollectionError as MetricsCollectionError | undefined

  let layout = (data.layout as PreviewDomSnapshot['layout']) ?? null
  if (!layout && elementMetrics) {
    const gridButtons = (data.buttons as PreviewDomSnapshot['buttons']) ?? []
    const classCounts = (data.classCounts as Record<string, number>) ?? {}
    layout = buildLayoutMetricsFromElementProbes(elementMetrics, {
      buttonCountInGrid: gridButtons.length,
      gridButtonsWithCalcBtn: classCounts['calc-btn'] ?? 0,
      hasMediaQueryRule: Boolean(
        (data.layout as { hasMediaQueryRule?: boolean } | null)?.hasMediaQueryRule ??
          data.hasMediaQueryRule
      ),
    })
  }

  const snapshot: PreviewDomSnapshot = {
    ok: Boolean(data.ok),
    visibleText: (data.visibleText as string[]) ?? [],
    buttons: (data.buttons as PreviewDomSnapshot['buttons']) ?? [],
    inputs: (data.inputs as PreviewDomSnapshot['inputs']) ?? [],
    classCounts: (data.classCounts as Record<string, number>) ?? {},
    layout,
    elementMetrics,
    metricsCollectionError: primaryError,
    metricsCollectionErrors:
      metricsCollectionErrors.length > 0 ? metricsCollectionErrors : undefined,
    url: (data.url as string) ?? url,
    unavailableReason: data.unavailableReason as string | undefined,
    interaction: data.interaction as PreviewDomSnapshot['interaction'],
    timestamp: Date.now(),
  }

  return enrichPreviewDomLayout(snapshot)
}

async function inspectViaLiveWebview(
  projectId: string,
  previewUrl: string | null,
  timeoutMs: number
): Promise<PreviewDomSnapshot | null> {
  const inspector = getPreviewDomInspector(projectId)
  if (!inspector) return null
  try {
    return await inspector({ previewUrl, timeoutMs })
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Live webview DOM inspection failed'
    return emptySnapshot(previewUrl, msg)
  }
}

async function inspectViaElectronHiddenWindow(
  projectId: string,
  previewUrl: string | null,
  timeoutMs: number
): Promise<PreviewDomSnapshot | null> {
  if (!isElectronDesktop() || !previewUrl) return null
  const api = getElectronAPI()
  const fn = api?.inspectPreviewDom
  if (typeof fn !== 'function') return null
  try {
    const raw = await fn(projectId, previewUrl, { timeoutMs })
    return parseInspectPayload(raw, previewUrl)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Preview DOM inspection failed'
    return emptySnapshot(previewUrl, msg)
  }
}

/**
 * Inspect rendered preview DOM (key truth for task verification).
 *
 * Order: live webview (Preview panel) → Electron hidden window → unavailable.
 */
export async function inspectPreviewDom(opts: {
  projectId: string
  previewUrl?: string | null
  timeoutMs?: number
}): Promise<PreviewDomSnapshot> {
  const timeoutMs = opts.timeoutMs ?? 12_000
  const previewUrl = opts.previewUrl?.trim() || null

  if (!previewUrl) {
    return emptySnapshot(null, 'No preview URL — start the dev server to verify rendered UI.')
  }

  if (!isElectronDesktop()) {
    return emptySnapshot(previewUrl, 'DOM verification requires desktop preview (Electron).')
  }

  const live = await inspectViaLiveWebview(opts.projectId, previewUrl, timeoutMs)
  if (live?.ok) return live

  const hidden = await inspectViaElectronHiddenWindow(opts.projectId, previewUrl, timeoutMs)
  if (hidden) return hidden

  return (
    live ??
    hidden ??
    emptySnapshot(previewUrl, 'Preview DOM inspection unavailable (no webview and no Electron bridge).')
  )
}

/** Run DOM inspect script on an Electron webview tag (Preview panel). */
export async function executeDomInspectOnWebview(
  webview: Electron.WebviewTag,
  previewUrl: string | null,
  timeoutMs = 12_000
): Promise<PreviewDomSnapshot> {
  const wv = webview as Electron.WebviewTag & {
    executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>
  }
  try {
    const raw = await Promise.race([
      wv.executeJavaScript(PREVIEW_DOM_INSPECT_SCRIPT, true),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Webview DOM inspection timed out')), timeoutMs)
      ),
    ])
    return parseInspectPayload(raw, previewUrl)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Webview DOM inspection failed'
    return emptySnapshot(previewUrl, msg)
  }
}
