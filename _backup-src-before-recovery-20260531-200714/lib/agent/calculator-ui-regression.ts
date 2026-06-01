import {
  detectForbiddenCalculatorClassNames,
  isCalculatorUiObjective,
  validateCalculatorAppTsx,
  validateCalculatorIndexCss,
} from '@/lib/agent/calculator-ui-contract'
import {
  evaluateCalculatorLayout,
  looksLikePlainRowCalculator,
  type CalculatorLayoutMetrics,
} from '@/lib/agent/preview-verification/calculator-layout-metrics'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

export const MIN_CALC_BUTTON_PX = 44

const APP_PRESERVE: { label: string; test: (s: string) => boolean }[] = [
  { label: 'calc-shell', test: (s) => /className=["'][^"']*calc-shell/.test(s) },
  { label: 'calc-display', test: (s) => /className=["'][^"']*calc-display/.test(s) },
  { label: 'calc-grid', test: (s) => /className=["'][^"']*calc-grid/.test(s) },
  { label: 'calc-btn', test: (s) => /className=["'][^"']*calc-btn/.test(s) },
]

const CSS_PRESERVE: { label: string; test: (s: string) => boolean }[] = [
  { label: '.calc-shell', test: (s) => /\.calc-shell\s*\{/.test(s) },
  { label: '.calc-display', test: (s) => /\.calc-display\s*\{/.test(s) },
  { label: '.calc-grid', test: (s) => /\.calc-grid\s*\{/.test(s) },
  { label: '.calc-btn', test: (s) => /\.calc-btn\s*\{/.test(s) },
  {
    label: '.calc-grid display:grid',
    test: (s) => /\.calc-grid\s*\{[^}]*display\s*:\s*grid/i.test(s),
  },
  { label: '@media', test: (s) => /@media\s*\(/.test(s) },
]

export interface CalculatorDomScoreComparison {
  accept: boolean
  beforeScore: number
  afterScore: number
  reason?: string
}

function hadWorkingContract(before: string, markers: { test: (s: string) => boolean }[]): boolean {
  return markers.filter((m) => m.test(before)).length >= 3
}

/** Reject repairs that strip contract markers the previous version had. */
export function validateCalculatorRepairPreservesContract(opts: {
  beforeApp?: string
  afterApp?: string
  beforeCss?: string
  afterCss?: string
}): { ok: boolean; errors: string[] } {
  const errors: string[] = []
  const { beforeApp, afterApp, beforeCss, afterCss } = opts

  if (beforeApp?.trim() && afterApp?.trim() && hadWorkingContract(beforeApp, APP_PRESERVE)) {
    for (const m of APP_PRESERVE) {
      if (m.test(beforeApp) && !m.test(afterApp)) {
        errors.push(`UI repair removed required App marker: ${m.label}`)
      }
    }
    errors.push(...detectForbiddenCalculatorClassNames(afterApp))
    const plainRow =
      /<button\b/i.test(afterApp) &&
      !/className=["'][^"']*calc-grid/.test(afterApp) &&
      /className=["'][^"']*calc-grid/.test(beforeApp)
    if (plainRow) {
      errors.push('UI repair reduced keypad to unstyled button row (missing calc-grid)')
    }
  }

  if (beforeCss?.trim() && afterCss?.trim() && hadWorkingContract(beforeCss, CSS_PRESERVE)) {
    for (const m of CSS_PRESERVE) {
      if (m.test(beforeCss) && !m.test(afterCss)) {
        errors.push(`UI repair removed required CSS marker: ${m.label}`)
      }
    }
    errors.push(...detectForbiddenCalculatorClassNames('', afterCss))
  }

  return { ok: errors.length === 0, errors: [...new Set(errors)] }
}

export function validateCalculatorFileRepair(opts: {
  path: string
  before: string
  after: string
  objective: string
}): { ok: boolean; errors: string[] } {
  if (!isCalculatorUiObjective(opts.objective)) return { ok: true, errors: [] }
  const norm = opts.path.replace(/\\/g, '/')
  const before = opts.before ?? ''
  const after = opts.after ?? ''
  if (!before.trim()) return { ok: true, errors: [] }

  if (norm.endsWith('App.tsx') || norm.endsWith('App.jsx')) {
    const preserve = validateCalculatorRepairPreservesContract({
      beforeApp: before,
      afterApp: after,
    })
    if (!preserve.ok) return preserve
    const beforeOk = validateCalculatorAppTsx(before).ok
    const afterVal = validateCalculatorAppTsx(after)
    if (beforeOk && !afterVal.ok) {
      return { ok: false, errors: afterVal.errors.map((e) => `UI repair weakened App contract: ${e}`) }
    }
    return { ok: true, errors: [] }
  }

  if (norm.endsWith('.css')) {
    const preserve = validateCalculatorRepairPreservesContract({ beforeCss: before, afterCss: after })
    if (!preserve.ok) return preserve
    const beforeOk = validateCalculatorIndexCss(before).ok
    const afterVal = validateCalculatorIndexCss(after)
    if (beforeOk && !afterVal.ok) {
      return { ok: false, errors: afterVal.errors.map((e) => `UI repair weakened CSS contract: ${e}`) }
    }
  }

  return { ok: true, errors: [] }
}

export function scoreCalculatorLayoutMetrics(m: CalculatorLayoutMetrics | undefined): number {
  if (!m) return 0
  let score = 0
  if (m.hasCalcShell) score += 12
  if (m.hasCalcDisplay) score += 12
  if (m.hasCalcGrid) score += 18
  if ((m.gridDisplay ?? '').includes('grid')) score += 14
  if (m.gridColumnCount >= 3) score += 10
  if (m.buttonSampleWidth >= MIN_CALC_BUTTON_PX && m.buttonSampleHeight >= MIN_CALC_BUTTON_PX) {
    score += 16
  } else if (m.buttonSampleWidth >= 36 && m.buttonSampleHeight >= 36) {
    score += 6
  }
  if (m.hasMediaQueryRule) score += 8
  if (
    m.shellCenteredInViewport ||
    (m.centeringSource && m.centeringSource !== 'none')
  ) {
    score += 10
  }
  return score
}

export function scoreCalculatorDomSnapshot(
  snapshot: PreviewDomSnapshot | null | undefined
): number {
  if (!snapshot?.ok) return 0
  if (looksLikePlainRowCalculator(snapshot)) return 0

  let score = 0
  const cc = snapshot.classCounts ?? {}
  if ((cc['calc-shell'] ?? 0) > 0) score += 10
  if ((cc['calc-display'] ?? 0) > 0) score += 10
  if ((cc['calc-grid'] ?? 0) > 0) score += 14
  if ((cc['calc-btn'] ?? 0) >= 4) score += 10

  score += scoreCalculatorLayoutMetrics(snapshot.layout ?? undefined)

  const layoutEval = evaluateCalculatorLayout(snapshot.layout ?? undefined)
  if (layoutEval.passed) score += 20
  else score += Math.max(0, 12 - layoutEval.issues.length * 3)

  return score
}

export function compareCalculatorDomVerification(opts: {
  beforeScore: number
  afterScore: number
  beforeSnapshot?: PreviewDomSnapshot | null
  afterSnapshot?: PreviewDomSnapshot | null
}): CalculatorDomScoreComparison {
  const { beforeScore, afterScore, beforeSnapshot, afterSnapshot } = opts

  const beforePlain =
    beforeSnapshot && looksLikePlainRowCalculator(beforeSnapshot) ? true : false
  const afterPlain = afterSnapshot && looksLikePlainRowCalculator(afterSnapshot) ? true : false

  if (!beforePlain && afterPlain) {
    return {
      accept: false,
      beforeScore,
      afterScore,
      reason: 'Post-repair preview regressed to plain row of default buttons',
    }
  }

  if (beforeScore > 0 && afterScore < beforeScore) {
    return {
      accept: false,
      beforeScore,
      afterScore,
      reason: `Post-repair DOM verification score regressed (${afterScore} < ${beforeScore})`,
    }
  }

  return { accept: true, beforeScore, afterScore }
}
