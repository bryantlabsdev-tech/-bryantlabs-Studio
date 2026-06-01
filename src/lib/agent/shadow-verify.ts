import { inspectPreviewDom } from '@/lib/agent/preview-verification'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import type { ComposerVerificationResult } from '@/types/composer'
import { useDesktopStore } from '@/store/useDesktopStore'

export interface ShadowDomDiff {
  ok: boolean
  skipped: boolean
  layoutChanged: boolean
  buttonDelta: number
  inputDelta: number
  newClasses: string[]
  removedClasses: string[]
  summary: string
}

export interface ShadowVerificationResult {
  before: PreviewDomSnapshot | null
  after: PreviewDomSnapshot
  diff: ShadowDomDiff
}

const baselineByKey = new Map<string, PreviewDomSnapshot>()

export function shadowVerifyKey(projectId: string, runId?: string | null): string {
  return runId ? `${projectId}:${runId}` : projectId
}

/** Store pre-edit DOM snapshot for shadow diff after apply. */
export function captureShadowBaseline(key: string, snapshot: PreviewDomSnapshot): void {
  if (!snapshot.ok) return
  baselineByKey.set(key, { ...snapshot, timestamp: snapshot.timestamp ?? Date.now() })
}

export function getShadowBaseline(key: string): PreviewDomSnapshot | null {
  return baselineByKey.get(key) ?? null
}

export function clearShadowBaseline(key: string): void {
  baselineByKey.delete(key)
}

function classKeys(snapshot: PreviewDomSnapshot): Set<string> {
  return new Set(Object.keys(snapshot.classCounts ?? {}))
}

function countButtons(snapshot: PreviewDomSnapshot): number {
  return snapshot.buttons?.length ?? 0
}

function countInputs(snapshot: PreviewDomSnapshot): number {
  return snapshot.inputs?.length ?? 0
}

/** Deterministic DOM diff — no vision; structural counts + class map delta. */
export function diffPreviewDomSnapshots(
  before: PreviewDomSnapshot,
  after: PreviewDomSnapshot
): ShadowDomDiff {
  if (!before.ok || !after.ok) {
    return {
      ok: false,
      skipped: true,
      layoutChanged: false,
      buttonDelta: 0,
      inputDelta: 0,
      newClasses: [],
      removedClasses: [],
      summary: 'DOM snapshot unavailable for shadow diff',
    }
  }

  const beforeClasses = classKeys(before)
  const afterClasses = classKeys(after)
  const newClasses = [...afterClasses].filter((c) => !beforeClasses.has(c))
  const removedClasses = [...beforeClasses].filter((c) => !afterClasses.has(c))
  const buttonDelta = countButtons(after) - countButtons(before)
  const inputDelta = countInputs(after) - countInputs(before)

  const layoutChanged =
    newClasses.length > 0 ||
    removedClasses.length > 0 ||
    buttonDelta !== 0 ||
    inputDelta !== 0 ||
    (before.visibleText?.join(' ') ?? '') !== (after.visibleText?.join(' ') ?? '')

  const parts: string[] = []
  if (buttonDelta) parts.push(`buttons ${buttonDelta > 0 ? '+' : ''}${buttonDelta}`)
  if (inputDelta) parts.push(`inputs ${inputDelta > 0 ? '+' : ''}${inputDelta}`)
  if (newClasses.length) parts.push(`+classes: ${newClasses.slice(0, 4).join(', ')}`)
  if (removedClasses.length) parts.push(`-classes: ${removedClasses.slice(0, 4).join(', ')}`)

  const summary = layoutChanged
    ? `Preview DOM changed (${parts.join('; ') || 'visible text'})`
    : 'Preview DOM unchanged (shadow verify)'

  return {
    ok: true,
    skipped: false,
    layoutChanged,
    buttonDelta,
    inputDelta,
    newClasses,
    removedClasses,
    summary,
  }
}

export async function captureShadowBaselineFromPreview(opts: {
  projectId: string
  runId?: string | null
  previewUrl: string | null
}): Promise<PreviewDomSnapshot | null> {
  const snapshot = await inspectPreviewDom({
    projectId: opts.projectId,
    previewUrl: opts.previewUrl,
  })
  if (snapshot.ok) {
    captureShadowBaseline(shadowVerifyKey(opts.projectId, opts.runId), snapshot)
  }
  return snapshot.ok ? snapshot : null
}

/**
 * Post-apply shadow verification: compare current preview DOM to stored baseline.
 */
export async function runShadowVerification(opts: {
  projectId: string
  runId?: string | null
  previewUrl: string | null
}): Promise<ShadowVerificationResult> {
  const key = shadowVerifyKey(opts.projectId, opts.runId)
  const before = getShadowBaseline(key)
  const after = await inspectPreviewDom({
    projectId: opts.projectId,
    previewUrl: opts.previewUrl,
  })

  if (!before) {
    return {
      before: null,
      after,
      diff: {
        ok: true,
        skipped: true,
        layoutChanged: false,
        buttonDelta: 0,
        inputDelta: 0,
        newClasses: [],
        removedClasses: [],
        summary: 'No pre-edit DOM baseline (skipped shadow diff)',
      },
    }
  }

  return {
    before,
    after,
    diff: diffPreviewDomSnapshots(before, after),
  }
}

export async function ensureShadowBaseline(opts: {
  projectId: string
  runId?: string | null
}): Promise<void> {
  const previewUrl = useDesktopStore.getState().previewUrl || null
  if (!previewUrl) return
  await captureShadowBaselineFromPreview({
    projectId: opts.projectId,
    runId: opts.runId,
    previewUrl,
  })
}

export function releaseShadowBaseline(projectId: string, runId?: string | null): void {
  clearShadowBaseline(shadowVerifyKey(projectId, runId))
}

export async function runUnifiedShadowVerification(opts: {
  projectId: string
  runId?: string | null
}): Promise<ShadowVerificationResult> {
  const previewUrl = useDesktopStore.getState().previewUrl || null
  return runShadowVerification({
    projectId: opts.projectId,
    runId: opts.runId,
    previewUrl,
  })
}

export function shadowNoteForStream(result: ShadowVerificationResult): string | null {
  if (result.diff.skipped) return null
  return result.diff.summary
}

export function mergeShadowIntoComposerVerification(
  base: ComposerVerificationResult,
  shadow: ShadowVerificationResult
): ComposerVerificationResult {
  if (shadow.diff.skipped) return base
  const shadowNote = shadow.diff.layoutChanged
    ? shadow.diff.summary
    : `${shadow.diff.summary} — review if unexpected`
  return {
    ...base,
    message: base.ok ? `${base.message}; ${shadowNote}` : `${base.message}; ${shadowNote}`,
  }
}
