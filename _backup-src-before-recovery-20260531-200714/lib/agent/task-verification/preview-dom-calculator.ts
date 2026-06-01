import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import {
  evaluateCalculatorLayout,
  isCalcGridVerified,
  isCalculatorCentered,
  looksLikePlainRowCalculator,
  type CalculatorLayoutMetrics,
} from '@/lib/agent/preview-verification/calculator-layout-metrics'
import {
  buildVerifierErrorDetail,
  evaluateStaticCalculatorVerification,
  isLayoutMetricsUnavailable,
  VERIFIER_ERROR_DETAIL_PREFIX,
} from '@/lib/agent/preview-verification/calculator-dom-metrics'

const MIN_BUTTON_PX = 36
const MIN_DISPLAY_HEIGHT_PX = 28
const MIN_DISPLAY_WIDTH_PX = 100
const MIN_SHELL_WIDTH_PX = 180
const MIN_GRID_COLUMNS = 3

export interface CalculatorDomCheckResult {
  passed: boolean
  detail: string
  verifierError?: boolean
}

function resolveLayout(
  snapshot: PreviewDomSnapshot
): { layout?: CalculatorLayoutMetrics; metricsUnavailable: boolean } {
  const layout = snapshot.layout ?? undefined
  const metricsUnavailable = isLayoutMetricsUnavailable(snapshot, layout)
  return { layout, metricsUnavailable }
}

function verifierErrorCheck(
  snapshot: PreviewDomSnapshot,
  label: string
): CalculatorDomCheckResult {
  return {
    passed: false,
    detail: buildVerifierErrorDetail(snapshot, label),
    verifierError: true,
  }
}

export function buildCalculatorDomCheck(
  requirementId: string,
  snapshot: PreviewDomSnapshot
): CalculatorDomCheckResult {
  if (looksLikePlainRowCalculator(snapshot)) {
    return {
      passed: false,
      detail:
        'Plain row of default browser buttons detected — add .calc-shell, .calc-display, .calc-grid, and styled .calc-btn rules in index.css',
    }
  }

  const { layout, metricsUnavailable } = resolveLayout(snapshot)
  const evalResult = evaluateCalculatorLayout(
    metricsUnavailable ? undefined : layout
  )

  if (metricsUnavailable && requirementId !== 'preview_calc_layout_quality') {
    const labels: Record<string, string> = {
      preview_calc_container_card: 'calculator card',
      preview_calc_display_prominent: 'display size',
      preview_calc_css_grid: 'CSS grid keypad',
      preview_calc_centered: 'centering',
      preview_calc_button_sizing: 'button dimensions',
      preview_calc_responsive_rules: 'responsive CSS',
    }
    return verifierErrorCheck(snapshot, labels[requirementId] ?? requirementId)
  }

  switch (requirementId) {
    case 'preview_calc_container_card': {
      if (!layout) {
        return verifierErrorCheck(snapshot, 'calculator card')
      }
      const ok =
        layout.hasCalcShell &&
        layout.shellWidth >= MIN_SHELL_WIDTH_PX &&
        layout.shellHeight >= 40
      return {
        passed: ok,
        detail: ok
          ? `Calculator card visible (${Math.round(layout.shellWidth)}×${Math.round(layout.shellHeight)}px)`
          : layout.hasCalcShell
            ? `Card too small (${Math.round(layout.shellWidth)}px wide; need ≥${MIN_SHELL_WIDTH_PX}px)`
            : 'Missing .calc-shell card container',
      }
    }
    case 'preview_calc_display_prominent': {
      if (!layout) {
        return verifierErrorCheck(snapshot, 'display size')
      }
      const ok =
        layout.hasCalcDisplay &&
        layout.displayWidth >= MIN_DISPLAY_WIDTH_PX &&
        layout.displayHeight >= MIN_DISPLAY_HEIGHT_PX
      return {
        passed: ok,
        detail: ok
          ? `Display prominent (${Math.round(layout.displayWidth)}×${Math.round(layout.displayHeight)}px)`
          : layout.hasCalcDisplay
            ? `Display too small (${Math.round(layout.displayWidth)}×${Math.round(layout.displayHeight)}px)`
            : 'Missing .calc-display element',
      }
    }
    case 'preview_calc_css_grid': {
      if (!layout) {
        return verifierErrorCheck(snapshot, 'CSS grid keypad')
      }
      const cols = layout.gridColumnCount
      const ok = isCalcGridVerified(layout)
      return {
        passed: ok,
        detail: ok
          ? `Keypad uses CSS grid (${cols} columns, ${layout.buttonCountInGrid} buttons with calc-btn)`
          : layout.hasCalcGrid
            ? !(layout.gridDisplay ?? '').includes('grid')
              ? `Keypad display is ${layout.gridDisplay || 'unknown'} — need display:grid on .calc-grid`
              : cols < MIN_GRID_COLUMNS
                ? `Grid has only ${cols} column(s) — buttons may be in one row`
                : !layout.gridButtonsAllCalcBtn
                  ? `Only ${layout.gridButtonsWithCalcBtnClass}/${layout.buttonCountInGrid} grid buttons have calc-btn`
                  : 'Grid template or columns missing on .calc-grid'
            : 'Missing .calc-grid — keypad must use display:grid',
      }
    }
    case 'preview_calc_centered': {
      if (!layout) {
        return verifierErrorCheck(snapshot, 'centering')
      }
      const ok = isCalculatorCentered(layout)
      return {
        passed: ok,
        detail: ok
          ? `Calculator centered (${layout.centeringSource || 'flex/viewport'})`
          : `Not centered (source=${layout.centeringSource || 'none'}; #root=${layout.rootIdDisplay || '?'}/${layout.rootIdJustifyContent || '?'}/${layout.rootIdAlignItems || '?'}; body=${layout.bodyDisplay || '?'}/${layout.bodyJustifyContent || '?'}/${layout.bodyAlignItems || '?'}; .calc-root=${layout.rootDisplay || '?'}/${layout.rootJustifyContent || '?'}/${layout.rootAlignItems || '?'})`,
      }
    }
    case 'preview_calc_button_sizing': {
      if (!layout) {
        return verifierErrorCheck(snapshot, 'button dimensions')
      }
      const ok =
        layout.buttonCountInGrid >= 6 &&
        layout.buttonSampleWidth >= MIN_BUTTON_PX &&
        layout.buttonSampleHeight >= MIN_BUTTON_PX
      return {
        passed: ok,
        detail: ok
          ? `Buttons sized (${Math.round(layout.buttonSampleWidth)}×${Math.round(layout.buttonSampleHeight)}px)`
          : layout.buttonCountInGrid < 1
            ? 'No buttons inside .calc-grid'
            : `Buttons too small (${Math.round(layout.buttonSampleWidth)}×${Math.round(layout.buttonSampleHeight)}px; need ≥${MIN_BUTTON_PX}px)`,
      }
    }
    case 'preview_calc_responsive_rules': {
      if (!layout) {
        return verifierErrorCheck(snapshot, 'responsive CSS')
      }
      return {
        passed: layout.hasMediaQueryRule,
        detail: layout.hasMediaQueryRule
          ? '@media rule found in stylesheets'
          : 'Add @media (max-width: …) rules for mobile-friendly calculator layout',
      }
    }
    case 'preview_calc_layout_quality':
      if (metricsUnavailable) {
        return {
          passed: false,
          detail: buildVerifierErrorDetail(snapshot, 'layout quality'),
          verifierError: true,
        }
      }
      return {
        passed: evalResult.passed,
        detail: evalResult.passed
          ? 'Calculator layout checks passed'
          : evalResult.issues.join('; '),
      }
    default:
      return { passed: true, detail: 'N/A' }
  }
}

export function isVerifierErrorDetail(detail?: string): boolean {
  return (detail ?? '').startsWith(VERIFIER_ERROR_DETAIL_PREFIX)
}

export function evaluateCalculatorStaticFallback(opts: {
  snapshot: PreviewDomSnapshot
  cssContent?: string
}): { passed: boolean; issues: string[] } {
  return evaluateStaticCalculatorVerification(opts)
}

/** Test helper — layout metrics matching the built-in calculator template. */
export function templateCalculatorLayoutMetrics(): CalculatorLayoutMetrics {
  return {
    hasCalcShell: true,
    hasCalcDisplay: true,
    hasCalcGrid: true,
    hasCalcRoot: true,
    shellWidth: 360,
    shellHeight: 420,
    displayWidth: 320,
    displayHeight: 48,
    displayFontSizePx: 24,
    gridDisplay: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gridColumnCount: 4,
    rootDisplay: 'flex',
    rootJustifyContent: 'center',
    rootAlignItems: 'center',
    bodyDisplay: 'block',
    bodyJustifyContent: 'normal',
    bodyAlignItems: 'normal',
    rootIdDisplay: 'block',
    rootIdJustifyContent: 'normal',
    rootIdAlignItems: 'normal',
    shellParentDisplay: 'flex',
    shellParentJustifyContent: 'center',
    shellParentAlignItems: 'center',
    shellCenteredInViewport: true,
    centeringSource: '.calc-root',
    buttonSampleWidth: 72,
    buttonSampleHeight: 48,
    buttonCountInGrid: 16,
    gridButtonsWithCalcBtnClass: 16,
    gridButtonsAllCalcBtn: true,
    hasMediaQueryRule: true,
  }
}

/** Body flex-centers the calculator (no .calc-root wrapper). */
export function bodyCenteredCalculatorLayoutMetrics(): CalculatorLayoutMetrics {
  return {
    ...templateCalculatorLayoutMetrics(),
    hasCalcRoot: false,
    rootDisplay: '',
    rootJustifyContent: '',
    rootAlignItems: '',
    bodyDisplay: 'flex',
    bodyJustifyContent: 'center',
    bodyAlignItems: 'center',
    shellParentDisplay: 'flex',
    shellParentJustifyContent: 'center',
    shellParentAlignItems: 'center',
    centeringSource: 'body',
  }
}

/** #root flex-centers the calculator. */
export function rootIdCenteredCalculatorLayoutMetrics(): CalculatorLayoutMetrics {
  return {
    ...templateCalculatorLayoutMetrics(),
    hasCalcRoot: false,
    rootDisplay: '',
    rootJustifyContent: '',
    rootAlignItems: '',
    rootIdDisplay: 'flex',
    rootIdJustifyContent: 'center',
    rootIdAlignItems: 'center',
    shellParentDisplay: 'flex',
    shellParentJustifyContent: 'center',
    shellParentAlignItems: 'center',
    centeringSource: '#root',
  }
}

/** Test helper — unstyled row of tiny default buttons. */
export function plainRowCalculatorLayoutMetrics(): CalculatorLayoutMetrics {
  return {
    hasCalcShell: false,
    hasCalcDisplay: false,
    hasCalcGrid: false,
    hasCalcRoot: false,
    shellWidth: 0,
    shellHeight: 0,
    displayWidth: 0,
    displayHeight: 0,
    displayFontSizePx: 0,
    gridDisplay: 'block',
    gridTemplateColumns: 'none',
    gridColumnCount: 0,
    rootDisplay: 'block',
    rootJustifyContent: 'normal',
    rootAlignItems: 'normal',
    bodyDisplay: 'block',
    bodyJustifyContent: 'normal',
    bodyAlignItems: 'normal',
    rootIdDisplay: 'block',
    rootIdJustifyContent: 'normal',
    rootIdAlignItems: 'normal',
    shellParentDisplay: 'block',
    shellParentJustifyContent: 'normal',
    shellParentAlignItems: 'normal',
    shellCenteredInViewport: false,
    centeringSource: 'none',
    buttonSampleWidth: 32,
    buttonSampleHeight: 22,
    buttonCountInGrid: 0,
    gridButtonsWithCalcBtnClass: 0,
    gridButtonsAllCalcBtn: false,
    hasMediaQueryRule: false,
  }
}
