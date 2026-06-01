/** Computed layout metrics from preview DOM inspection (calculator UI verification). */
export interface CalculatorLayoutMetrics {
  hasCalcShell: boolean
  hasCalcDisplay: boolean
  hasCalcGrid: boolean
  hasCalcRoot: boolean
  shellWidth: number
  shellHeight: number
  displayWidth: number
  displayHeight: number
  displayFontSizePx: number
  gridDisplay: string
  gridTemplateColumns: string
  gridColumnCount: number
  rootDisplay: string
  rootJustifyContent: string
  rootAlignItems: string
  bodyDisplay: string
  bodyJustifyContent: string
  bodyAlignItems: string
  rootIdDisplay: string
  rootIdJustifyContent: string
  rootIdAlignItems: string
  shellParentDisplay: string
  shellParentJustifyContent: string
  shellParentAlignItems: string
  shellCenteredInViewport: boolean
  /** Which centering path satisfied the verifier (diagnostics). */
  centeringSource: string
  buttonSampleWidth: number
  buttonSampleHeight: number
  buttonCountInGrid: number
  gridButtonsWithCalcBtnClass: number
  gridButtonsAllCalcBtn: boolean
  hasMediaQueryRule: boolean
}

export interface CalculatorLayoutEvaluation {
  passed: boolean
  issues: string[]
}

const MIN_BUTTON_PX = 44
const MIN_DISPLAY_HEIGHT_PX = 28
const MIN_DISPLAY_WIDTH_PX = 100
const MIN_SHELL_WIDTH_PX = 180
const MIN_GRID_COLUMNS = 3
const VIEWPORT_CENTER_TOLERANCE_RATIO = 0.12

function px(n: number): boolean {
  return Number.isFinite(n) && n > 0
}

export function countGridColumns(template: string): number {
  const t = (template ?? '').trim().toLowerCase()
  if (!t || t === 'none') return 0
  const repeat = t.match(/repeat\s*\(\s*(\d+)/)
  if (repeat?.[1]) return Math.max(0, parseInt(repeat[1], 10))
  return t.split(/\s+/).filter((p) => p && p !== 'none').length
}

export function isFlexCenterAlignment(
  display: string,
  justifyContent: string,
  alignItems: string
): boolean {
  const d = (display ?? '').toLowerCase()
  if (!d.includes('flex')) return false
  const jc = (justifyContent ?? '').toLowerCase()
  const ai = (alignItems ?? '').toLowerCase()
  const jcCenter =
    jc.includes('center') || jc === 'space-around' || jc === 'space-evenly'
  const aiCenter = ai.includes('center')
  return jcCenter && aiCenter
}

/** Legacy name — checks .calc-root flex center only. */
export function isRootCentered(metrics: CalculatorLayoutMetrics): boolean {
  return isCalcRootFlexCentered(metrics)
}

export function isCalcRootFlexCentered(metrics: CalculatorLayoutMetrics): boolean {
  return (
    metrics.hasCalcRoot &&
    (metrics.rootDisplay ?? '').includes('flex') &&
    isFlexCenterAlignment(
      metrics.rootDisplay,
      metrics.rootJustifyContent,
      metrics.rootAlignItems
    )
  )
}

/** True when page/body/#root/shell-parent flex center or shell is near viewport center. */
export function isCalculatorCentered(metrics: CalculatorLayoutMetrics): boolean {
  if (metrics.shellCenteredInViewport) return true
  if (metrics.centeringSource && metrics.centeringSource !== 'none') {
    return true
  }
  if (isCalcRootFlexCentered(metrics)) return true
  if (
    isFlexCenterAlignment(
      metrics.rootIdDisplay,
      metrics.rootIdJustifyContent,
      metrics.rootIdAlignItems
    )
  ) {
    return true
  }
  if (
    isFlexCenterAlignment(
      metrics.bodyDisplay,
      metrics.bodyJustifyContent,
      metrics.bodyAlignItems
    )
  ) {
    return true
  }
  if (
    metrics.hasCalcShell &&
    isFlexCenterAlignment(
      metrics.shellParentDisplay,
      metrics.shellParentJustifyContent,
      metrics.shellParentAlignItems
    )
  ) {
    return true
  }
  return false
}

export function isCalcGridVerified(metrics: CalculatorLayoutMetrics): boolean {
  if (!metrics.hasCalcGrid) return false
  if (!(metrics.gridDisplay ?? '').includes('grid')) return false
  const cols = metrics.gridColumnCount || countGridColumns(metrics.gridTemplateColumns)
  if (cols < MIN_GRID_COLUMNS) return false
  if (metrics.buttonCountInGrid < 1) return false
  if (!metrics.gridButtonsAllCalcBtn && metrics.gridButtonsWithCalcBtnClass < 1) {
    return false
  }
  return true
}

export function evaluateCalculatorLayout(
  metrics: CalculatorLayoutMetrics | undefined
): CalculatorLayoutEvaluation {
  if (!metrics) {
    return {
      passed: false,
      issues: ['Layout metrics unavailable — preview DOM must include computed styles'],
    }
  }

  const issues: string[] = []

  if (!metrics.hasCalcShell && !metrics.hasCalcRoot) {
    issues.push('Missing calculator container (.calc-shell or .calc-root)')
  } else if (metrics.hasCalcShell && metrics.shellWidth < MIN_SHELL_WIDTH_PX) {
    issues.push(
      `Calculator card too narrow (${Math.round(metrics.shellWidth)}px; need ≥${MIN_SHELL_WIDTH_PX}px)`
    )
  }

  if (!metrics.hasCalcDisplay) {
    issues.push('Missing visible display (.calc-display)')
  } else {
    if (metrics.displayWidth < MIN_DISPLAY_WIDTH_PX) {
      issues.push(
        `Display too narrow (${Math.round(metrics.displayWidth)}px; need ≥${MIN_DISPLAY_WIDTH_PX}px)`
      )
    }
    if (metrics.displayHeight < MIN_DISPLAY_HEIGHT_PX) {
      issues.push(
        `Display too short (${Math.round(metrics.displayHeight)}px; need ≥${MIN_DISPLAY_HEIGHT_PX}px)`
      )
    }
    if (metrics.displayFontSizePx > 0 && metrics.displayFontSizePx < 14) {
      issues.push(`Display font too small (${metrics.displayFontSizePx}px)`)
    }
  }

  if (!isCalcGridVerified(metrics)) {
    if (!metrics.hasCalcGrid) {
      issues.push('Missing keypad grid (.calc-grid)')
    } else if (!(metrics.gridDisplay ?? '').includes('grid')) {
      issues.push(`Keypad is not CSS grid (display: ${metrics.gridDisplay || 'unknown'})`)
    } else {
      const cols = metrics.gridColumnCount || countGridColumns(metrics.gridTemplateColumns)
      if (cols < MIN_GRID_COLUMNS) {
        issues.push(
          `Keypad grid has too few columns (${cols}; need ≥${MIN_GRID_COLUMNS} — buttons may be in a single row)`
        )
      } else if (!metrics.gridTemplateColumns || metrics.gridTemplateColumns === 'none') {
        issues.push('Keypad grid missing grid-template-columns')
      } else if (!metrics.gridButtonsAllCalcBtn) {
        issues.push(
          'Buttons inside .calc-grid must use class calc-btn (not unstyled default buttons)'
        )
      }
    }
  }

  if (!isCalculatorCentered(metrics)) {
    issues.push(
      'Calculator not centered — use flex center on #root, body, .calc-root, or shell parent, or center .calc-shell in the viewport'
    )
  }

  const btnW = metrics.buttonSampleWidth
  const btnH = metrics.buttonSampleHeight
  if (metrics.buttonCountInGrid > 0 && px(btnW) && px(btnH)) {
    if (btnW < MIN_BUTTON_PX || btnH < MIN_BUTTON_PX) {
      issues.push(
        `Buttons too small (${Math.round(btnW)}×${Math.round(btnH)}px; need ≥${MIN_BUTTON_PX}px — likely unstyled defaults)`
      )
    }
  } else if (metrics.buttonCountInGrid > 0) {
    issues.push('Could not measure button size in keypad grid')
  }

  if (!metrics.hasMediaQueryRule) {
    issues.push('No @media / responsive CSS rule detected in loaded stylesheets')
  }

  return { passed: issues.length === 0, issues }
}

/** Plain row of default browser buttons — common false-positive case. */
export function looksLikePlainRowCalculator(snapshot: {
  classCounts: Record<string, number>
  layout?: CalculatorLayoutMetrics | null
  buttons: { text?: string }[]
}): boolean {
  const grid = snapshot.classCounts['calc-grid'] ?? 0
  const shell = (snapshot.classCounts['calc-shell'] ?? 0) + (snapshot.classCounts['calc-root'] ?? 0)
  const display = snapshot.classCounts['calc-display'] ?? 0
  if (grid > 0 && shell > 0 && display > 0) return false

  const m = snapshot.layout
  if (m) {
    const tinyButtons =
      m.buttonSampleHeight > 0 &&
      m.buttonSampleHeight < MIN_BUTTON_PX &&
      m.buttonSampleWidth > 0 &&
      m.buttonSampleWidth < MIN_BUTTON_PX + 8
    return (
      !m.hasCalcGrid &&
      !m.hasCalcShell &&
      (m.buttonCountInGrid >= 6 || snapshot.buttons.length >= 6) &&
      tinyButtons
    )
  }

  return grid === 0 && shell === 0 && display === 0 && snapshot.buttons.length >= 6
}

export { VIEWPORT_CENTER_TOLERANCE_RATIO }
