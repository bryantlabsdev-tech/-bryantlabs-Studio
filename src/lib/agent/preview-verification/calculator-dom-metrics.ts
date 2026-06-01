import {
  cssDeclaresCalculatorPageCentering,
  normalizeCalculatorStylesheetContent,
  validateCalculatorIndexCss,
} from '@/lib/agent/calculator-ui-contract'
import type { CalculatorLayoutMetrics } from '@/lib/agent/preview-verification/calculator-layout-metrics'
import { countGridColumns } from '@/lib/agent/preview-verification/calculator-layout-metrics'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

export type MetricsCollectionErrorKind =
  | 'browser_unavailable'
  | 'selector_missing'
  | 'evaluate_failed'
  | 'timeout'
  | 'cross_origin'
  | 'null_element'
  | 'layout_missing_from_payload'
  | 'unknown'

export interface MetricsCollectionError {
  kind: MetricsCollectionErrorKind
  message: string
  selector?: string
}

export interface ElementRect {
  width: number
  height: number
  top: number
  left: number
}

export interface ElementMetricProbe {
  selector: string
  exists: boolean
  rect?: ElementRect
  display?: string
  justifyContent?: string
  alignItems?: string
  gridTemplateColumns?: string
  minHeight?: string
  height?: string
  error?: string
}

export type CalculatorElementMetricsMap = {
  calcShell?: ElementMetricProbe
  calcDisplay?: ElementMetricProbe
  calcGrid?: ElementMetricProbe
  calcBtn?: ElementMetricProbe
  body?: ElementMetricProbe
  root?: ElementMetricProbe
}

const CALC_CLASS_KEYS = ['calc-shell', 'calc-display', 'calc-grid', 'calc-btn'] as const

export function hasCalculatorClassMarkers(classCounts: Record<string, number>): boolean {
  return CALC_CLASS_KEYS.some((k) => (classCounts[k] ?? 0) > 0)
}

export function calculatorClassesPresent(snapshot: PreviewDomSnapshot | null | undefined): boolean {
  if (!snapshot?.ok) return false
  return hasCalculatorClassMarkers(snapshot.classCounts ?? {})
}

function numPx(v: string | undefined): number {
  const n = parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : 0
}

function flexCentered(
  display?: string,
  justifyContent?: string,
  alignItems?: string
): boolean {
  const d = (display ?? '').toLowerCase()
  if (!d.includes('flex')) return false
  const jc = (justifyContent ?? '').toLowerCase()
  const ai = (alignItems ?? '').toLowerCase()
  const jcOk = jc.includes('center') || jc === 'space-around' || jc === 'space-evenly'
  return jcOk && ai.includes('center')
}

function shellNearViewportCenter(rect: ElementRect | undefined): boolean {
  if (!rect || rect.width < 80 || rect.height < 80) return false
  const vw = typeof window !== 'undefined' ? window.innerWidth : 0
  const vh = typeof window !== 'undefined' ? window.innerHeight : 0
  if (!vw || !vh) return false
  const shellCx = rect.left + rect.width / 2
  const shellCy = rect.top + rect.height / 2
  const tolX = Math.max(24, vw * 0.12)
  const tolY = Math.max(24, vh * 0.12)
  return Math.abs(shellCx - vw / 2) <= tolX && Math.abs(shellCy - vh / 2) <= tolY
}

/** Build layout metrics from per-element probes (browser or reconstructed). */
export function buildLayoutMetricsFromElementProbes(
  probes: CalculatorElementMetricsMap,
  opts?: { buttonCountInGrid?: number; gridButtonsWithCalcBtn?: number; hasMediaQueryRule?: boolean }
): CalculatorLayoutMetrics {
  const shell = probes.calcShell
  const display = probes.calcDisplay
  const grid = probes.calcGrid
  const rootProbe = probes.root
  const body = probes.body
  const btn = probes.calcBtn

  const shellR = shell?.rect ?? { width: 0, height: 0, top: 0, left: 0 }
  const displayR = display?.rect ?? { width: 0, height: 0, top: 0, left: 0 }
  const btnR = btn?.rect ?? { width: 0, height: 0, top: 0, left: 0 }

  let centeringSource = 'none'
  if (shellNearViewportCenter(shell?.rect)) centeringSource = 'viewport'
  else if (flexCentered(rootProbe?.display, rootProbe?.justifyContent, rootProbe?.alignItems)) {
    centeringSource = '#root'
  } else if (flexCentered(body?.display, body?.justifyContent, body?.alignItems)) {
    centeringSource = 'body'
  }

  const gridCols = countGridColumns(grid?.gridTemplateColumns ?? '')
  const buttonCount = opts?.buttonCountInGrid ?? 0
  const gridBtnCalc = opts?.gridButtonsWithCalcBtn ?? 0

  return {
    hasCalcShell: shell?.exists === true,
    hasCalcDisplay: display?.exists === true,
    hasCalcGrid: grid?.exists === true,
    hasCalcRoot: false,
    shellWidth: shellR.width,
    shellHeight: shellR.height,
    displayWidth: displayR.width,
    displayHeight: displayR.height,
    displayFontSizePx: 0,
    gridDisplay: grid?.display ?? '',
    gridTemplateColumns: grid?.gridTemplateColumns ?? '',
    gridColumnCount: gridCols,
    rootDisplay: '',
    rootJustifyContent: '',
    rootAlignItems: '',
    bodyDisplay: body?.display ?? '',
    bodyJustifyContent: body?.justifyContent ?? '',
    bodyAlignItems: body?.alignItems ?? '',
    rootIdDisplay: rootProbe?.display ?? '',
    rootIdJustifyContent: rootProbe?.justifyContent ?? '',
    rootIdAlignItems: rootProbe?.alignItems ?? '',
    shellParentDisplay: '',
    shellParentJustifyContent: '',
    shellParentAlignItems: '',
    shellCenteredInViewport: centeringSource === 'viewport',
    centeringSource,
    buttonSampleWidth: btnR.width,
    buttonSampleHeight: btnR.height,
    buttonCountInGrid: buttonCount,
    gridButtonsWithCalcBtnClass: gridBtnCalc,
    gridButtonsAllCalcBtn: buttonCount > 0 && gridBtnCalc === buttonCount,
    hasMediaQueryRule: opts?.hasMediaQueryRule === true,
  }
}

export function parseMetricsCollectionErrors(
  raw: unknown
): MetricsCollectionError[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => {
      if (!item || typeof item !== 'object') return null
      const o = item as Record<string, unknown>
      const kind = String(o.kind ?? 'unknown') as MetricsCollectionErrorKind
      const message = String(o.message ?? 'unknown')
      const selector = o.selector != null ? String(o.selector) : undefined
      return { kind, message, selector }
    })
    .filter((x): x is MetricsCollectionError => x != null)
}

export function formatMetricsCollectionError(err: MetricsCollectionError): string {
  const sel = err.selector ? ` selector=${err.selector}` : ''
  return `${err.kind}:${err.message}${sel}`
}

/** Ensure snapshot.layout is populated when class markers exist. */
export function enrichPreviewDomLayout(snapshot: PreviewDomSnapshot): PreviewDomSnapshot {
  if (snapshot.layout) return snapshot

  const elementMetrics = snapshot.elementMetrics
  if (elementMetrics) {
    const btnCount = snapshot.buttons?.length ?? 0
    const calcBtnCount = snapshot.classCounts['calc-btn'] ?? 0
    const layout = buildLayoutMetricsFromElementProbes(elementMetrics, {
      buttonCountInGrid: btnCount,
      gridButtonsWithCalcBtn: calcBtnCount,
      hasMediaQueryRule: false,
    })
    return { ...snapshot, layout }
  }

  if (!snapshot.ok || !hasCalculatorClassMarkers(snapshot.classCounts ?? {})) {
    return snapshot
  }

  const err: MetricsCollectionError = {
    kind: 'layout_missing_from_payload',
    message:
      'DOM inspect returned calculator classes but no layout metrics (hidden preview path may need script sync)',
  }

  const minimal = buildLayoutMetricsFromClassCountsOnly(snapshot)
  return {
    ...snapshot,
    layout: minimal ?? null,
    metricsCollectionError: err,
  }
}

/** Existence-only layout when only classCounts are known (no computed geometry). */
export function buildLayoutMetricsFromClassCountsOnly(
  snapshot: PreviewDomSnapshot
): CalculatorLayoutMetrics | null {
  const cc = snapshot.classCounts ?? {}
  if (!hasCalculatorClassMarkers(cc)) return null

  const buttonCount = snapshot.buttons?.length ?? cc['calc-btn'] ?? 0
  const gridBtn = cc['calc-btn'] ?? 0

  return {
    hasCalcShell: (cc['calc-shell'] ?? 0) > 0,
    hasCalcDisplay: (cc['calc-display'] ?? 0) > 0,
    hasCalcGrid: (cc['calc-grid'] ?? 0) > 0,
    hasCalcRoot: (cc['calc-root'] ?? 0) > 0,
    shellWidth: 0,
    shellHeight: 0,
    displayWidth: 0,
    displayHeight: 0,
    displayFontSizePx: 0,
    gridDisplay: '',
    gridTemplateColumns: '',
    gridColumnCount: 0,
    rootDisplay: '',
    rootJustifyContent: '',
    rootAlignItems: '',
    bodyDisplay: '',
    bodyJustifyContent: '',
    bodyAlignItems: '',
    rootIdDisplay: '',
    rootIdJustifyContent: '',
    rootIdAlignItems: '',
    shellParentDisplay: '',
    shellParentJustifyContent: '',
    shellParentAlignItems: '',
    shellCenteredInViewport: false,
    centeringSource: 'none',
    buttonSampleWidth: 0,
    buttonSampleHeight: 0,
    buttonCountInGrid: buttonCount,
    gridButtonsWithCalcBtnClass: gridBtn,
    gridButtonsAllCalcBtn: gridBtn > 0 && gridBtn === buttonCount,
    hasMediaQueryRule: false,
  }
}

export function isLayoutMetricsUnavailable(
  snapshot: PreviewDomSnapshot,
  layout: CalculatorLayoutMetrics | undefined
): boolean {
  if (!snapshot.ok) return true
  if (!calculatorClassesPresent(snapshot)) return false
  if (!layout) return true
  if (snapshot.metricsCollectionError?.kind === 'layout_missing_from_payload') {
    return true
  }
  const noGeometry =
    layout.shellWidth === 0 &&
    layout.displayWidth === 0 &&
    layout.buttonSampleWidth === 0 &&
    layout.buttonCountInGrid > 0
  return noGeometry
}

export interface StaticCalculatorVerification {
  passed: boolean
  issues: string[]
}

export function evaluateStaticCalculatorVerification(opts: {
  snapshot: PreviewDomSnapshot
  cssContent?: string
}): StaticCalculatorVerification {
  const cc = opts.snapshot.classCounts ?? {}
  const issues: string[] = []

  if ((cc['calc-shell'] ?? 0) < 1) issues.push('Missing .calc-shell in DOM')
  if ((cc['calc-display'] ?? 0) < 1) issues.push('Missing .calc-display in DOM')
  if ((cc['calc-grid'] ?? 0) < 1) issues.push('Missing .calc-grid in DOM')
  if ((cc['calc-btn'] ?? 0) < 1) issues.push('Missing .calc-btn in DOM')

  const css = opts.cssContent ?? ''
  if (!css.trim()) {
    issues.push('index.css not available for static verification')
  } else {
    const cssVal = validateCalculatorIndexCss(css)
    const normalizedCss = normalizeCalculatorStylesheetContent(css).trim()
    if (!cssVal.ok) {
      issues.push(...cssVal.errors.slice(0, 4))
    } else {
      if (!/\.calc-grid\s*\{[^}]*display\s*:\s*grid/i.test(normalizedCss)) {
        issues.push('index.css missing .calc-grid { display: grid }')
      }
      if (!cssDeclaresCalculatorPageCentering(normalizedCss)) {
        issues.push('index.css missing #root/body centering')
      }
      if (!/@media\s*\(/i.test(normalizedCss)) {
        issues.push('index.css missing @media responsive rules')
      }
    }
  }

  return { passed: issues.length === 0, issues }
}

export const VERIFIER_ERROR_DETAIL_PREFIX = 'verifier_error:'

export function buildVerifierErrorDetail(
  snapshot: PreviewDomSnapshot,
  checkLabel: string
): string {
  const err = snapshot.metricsCollectionError
  const extra = err ? ` (${formatMetricsCollectionError(err)})` : ''
  const probeErrors = (snapshot.metricsCollectionErrors ?? [])
    .slice(0, 3)
    .map(formatMetricsCollectionError)
    .join('; ')
  const probePart = probeErrors ? ` [${probeErrors}]` : ''
  return `${VERIFIER_ERROR_DETAIL_PREFIX} ${checkLabel} — layout metrics unavailable${extra}${probePart}`
}
