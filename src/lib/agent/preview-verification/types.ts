import type {
  CalculatorElementMetricsMap,
  MetricsCollectionError,
} from '@/lib/agent/preview-verification/calculator-dom-metrics'
import type { CalculatorLayoutMetrics } from '@/lib/agent/preview-verification/calculator-layout-metrics'

export type { CalculatorLayoutMetrics } from '@/lib/agent/preview-verification/calculator-layout-metrics'
export type VerificationLevel = 'source' | 'dom' | 'visual'

export interface PreviewDomElementRef {
  text?: string
  ariaLabel?: string
  classes?: string[]
}

export interface PreviewDomInputRef {
  placeholder?: string
  ariaLabel?: string
  value?: string
  type?: string
  classes?: string[]
}

/**
 * Rendered DOM snapshot — intended for deterministic verifiers.
 *
 * Note: we do not implement vision; DOM snapshot is purely structured queries.
 */
export interface PreviewInteractionProbe {
  storageAvailable: boolean
  storageWriteOk: boolean
  buttonPresent: boolean
  buttonClickResponsive: boolean
  formPresent: boolean
  reactRootPresent: boolean
  routeSignal: boolean
}

export interface PreviewDomSnapshot {
  ok: boolean
  url?: string | null
  visibleText: string[]
  buttons: PreviewDomElementRef[]
  inputs: PreviewDomInputRef[]
  interaction?: PreviewInteractionProbe
  /** A lightweight “class presence” map (className -> count). */
  classCounts: Record<string, number>
  /** Computed calculator layout (DOM inspect script). */
  layout?: CalculatorLayoutMetrics | null
  /** Per-selector probes (.calc-shell, .calc-display, .calc-grid, .calc-btn, body, #root). */
  elementMetrics?: CalculatorElementMetricsMap | null
  metricsCollectionError?: MetricsCollectionError
  metricsCollectionErrors?: MetricsCollectionError[]
  unavailableReason?: string
  timestamp?: number
}

