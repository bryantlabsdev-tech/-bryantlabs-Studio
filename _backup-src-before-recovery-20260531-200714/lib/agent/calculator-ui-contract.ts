import { isCalculatorAppIntent } from '@/lib/agent/app-intent'
import { stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'
import { containsPlaceholderScaffoldContent } from '@/lib/agent/scaffold-guard'
import type { TaskRequirementCheck } from '@/lib/agent/task-verification/types'

export const CALC_MIN_BUTTON_HEIGHT_PX = 44

export const CALCULATOR_UI_CLASS_NAMES = [
  'calc-shell',
  'calc-display',
  'calc-grid',
  'calc-btn',
  'calc-btn--operator',
  'calc-btn--equals',
  'calc-btn--wide',
] as const

export function isCalculatorUiObjective(objective: string | undefined): boolean {
  return isCalculatorAppIntent(objective)
}

export function calculatorAppTsxContractPromptBlock(): string {
  return [
    'Calculator App.tsx requirements (pre-apply validation — all required):',
    '- import "./index.css" ONLY — never import "./App.css"',
    '- export default function App() with full working calculator logic (useState, operators, equals, clear)',
    '- Exact class names: calc-shell, calc-display, calc-grid, calc-btn (never calculator, display, grid)',
    '- Backspace/delete: del handler or aria-label Delete with a visible DEL/⌫ button',
    '- Keyboard support: useEffect + window keydown (digits, operators, Enter/=, Escape, Backspace)',
    '- No placeholder/TODO comments; no scaffold text',
  ].join('\n')
}

export function calculatorIndexCssContractPromptBlock(): string {
  return [
    'Calculator index.css requirements (raw CSS only — pre-apply validation):',
    '- Output raw CSS only: no markdown, no code fences, no leading word "css"',
    '- Page layout: html, body, #root { min-height: 100vh; }',
    '- Center the app: #root { display: flex; align-items: center; justify-content: center; }',
    '  (OR body { display: flex; align-items: center; justify-content: center; min-height: 100vh; }',
    '   OR .calc-root with the same flex center rules)',
    '- Exact selectors: .calc-shell, .calc-display, .calc-grid, .calc-btn',
    '- .calc-grid { display: grid; grid-template-columns: repeat(4, 1fr); ... }',
    '- .calc-btn { min-height: 44px; ... } (buttons must be at least 44px tall)',
    '- @media (max-width: ...) { responsive adjustments }',
    '- Never use .calculator, .display, or .grid as primary selectors',
  ].join('\n')
}

/** CSS declares page-level centering (#root, body, or .calc-root flex center). */
function cssBlockFlexCenter(block: string): boolean {
  return (
    /display\s*:\s*flex/i.test(block) &&
    /justify-content\s*:\s*center/i.test(block) &&
    /align-items\s*:\s*center/i.test(block)
  )
}

function selectorListIncludes(selectors: string, needle: RegExp): boolean {
  return selectors.split(',').some((s) => needle.test(s.trim()))
}

export function cssDeclaresCalculatorPageCentering(css: string): boolean {
  const blocks = [...css.matchAll(/([^{}]+)\{([^}]*)\}/gi)]
  let shellMarginAuto = false
  let hasViewportMinHeight = false

  for (const match of blocks) {
    const selectors = match[1] ?? ''
    const body = match[2] ?? ''
    if (/min-height\s*:\s*100vh/i.test(body)) {
      if (
        selectorListIncludes(selectors, /^(?:html|body|#root)$/i) ||
        /#root|body|html/i.test(selectors)
      ) {
        hasViewportMinHeight = true
      }
    }
    if (selectorListIncludes(selectors, /^\.calc-shell$/i) && /margin\s*:\s*0\s+auto/i.test(body)) {
      shellMarginAuto = true
    }
    if (!cssBlockFlexCenter(body)) continue
    if (selectorListIncludes(selectors, /^#root$/i) || /(?:^|[\s,])#root(?:\s|,|$)/.test(selectors)) {
      return true
    }
    if (selectorListIncludes(selectors, /^body$/i)) return true
    if (selectorListIncludes(selectors, /^\.calc-root$/i)) return true
  }

  return shellMarginAuto && hasViewportMinHeight
}

export function cssDeclaresMinHeightViewport(css: string): boolean {
  return /min-height\s*:\s*100vh/i.test(css)
}

const CSS_ONLY_DOM_CHECK_IDS = new Set([
  'preview_calc_centered',
  'preview_calc_css_grid',
  'preview_calc_layout_quality',
  'preview_calc_responsive_rules',
  'preview_calc_button_sizing',
  'preview_calc_display_prominent',
  'preview_calc_container_card',
])

/** Build passed but only DOM layout/CSS presentation checks failed. */
export function shouldRepairCalculatorCssOnly(opts: {
  result: { checks: TaskRequirementCheck[]; technical: { buildPassed: boolean } }
  appContent?: string
  objective: string
  taskStatus: string
}): boolean {
  if (
    !shouldRetryUiFixNotNoProgress({
      taskStatus: opts.taskStatus,
      buildPassed: opts.result.technical.buildPassed,
    })
  ) {
    return false
  }
  if (!isCalculatorUiObjective(opts.objective)) return false
  if (!opts.appContent?.trim()) return false
  const app = validateCalculatorAppTsx(opts.appContent)
  if (!app.ok) return false
  const failed = opts.result.checks.filter((c) => c.required && !c.passed)
  if (!failed.length) return false
  return failed.every((c) => CSS_ONLY_DOM_CHECK_IDS.has(c.id))
}

export interface CalculatorStylesheetNormalizeResult {
  content: string
  cssLanguageLabelStripped: boolean
}

/** Strip leading language labels / fences before CSS contract validation. */
export function normalizeCalculatorStylesheetContentDetailed(
  raw: string
): CalculatorStylesheetNormalizeResult {
  let stripped = false
  let s = raw.trim()

  const fullFence = s.match(/^```(?:css)?\s*\n?([\s\S]*?)\n?```\s*$/i)
  if (fullFence) {
    s = fullFence[1].trim()
    stripped = true
  } else {
    const unfenced = stripMarkdownFences(s)
    if (unfenced !== s) {
      s = unfenced
      stripped = true
    }
    if (/^```css\s*\n/i.test(s)) {
      s = s.replace(/^```css\s*\n/i, '').replace(/\n?```\s*$/i, '').trim()
      stripped = true
    } else if (/^```\s*\n/i.test(s) && !/^```[\w]/.test(s)) {
      s = s.replace(/^```\s*\n/i, '').replace(/\n?```\s*$/i, '').trim()
      stripped = true
    }
  }

  let prev = ''
  while (prev !== s) {
    prev = s
    if (/^css\s+/i.test(s)) {
      s = s.replace(/^css\s+/i, '')
      stripped = true
    }
    if (/^css\s*[\r\n]+/i.test(s)) {
      s = s.replace(/^css\s*[\r\n]+/i, '')
      stripped = true
    }
  }

  return { content: s.trim(), cssLanguageLabelStripped: stripped }
}

/** @deprecated Prefer normalizeCalculatorStylesheetContentDetailed for strip logging. */
export function normalizeCalculatorStylesheetContent(raw: string): string {
  return normalizeCalculatorStylesheetContentDetailed(raw).content
}

export function formatCssLanguageLabelStrippedLog(stripped: boolean): string {
  return `cssLanguageLabelStripped=${stripped}`
}

export function hasCalculatorPlaceholderComments(content: string): boolean {
  if (containsPlaceholderScaffoldContent(content)) return true
  return (
    /\/\/\s*(?:todo|fixme|implement|replace|placeholder|your code here)/i.test(content) ||
    /\/\*\s*(?:todo|fixme|implement|replace|placeholder)/i.test(content)
  )
}

function calcBtnMinHeightPx(css: string): number | null {
  const rule = css.match(/\.calc-btn\s*\{[^}]*\}/i)?.[0] ?? ''
  const minH = rule.match(/min-height\s*:\s*(\d+(?:\.\d+)?)\s*px/i)
  if (minH) return parseFloat(minH[1])
  const h = rule.match(/(?:^|[^-])height\s*:\s*(\d+(?:\.\d+)?)\s*px/i)
  if (h) return parseFloat(h[1])
  return null
}

export interface CalculatorContractValidation {
  ok: boolean
  errors: string[]
}

/** Reject generic .calculator / .display / .grid class names. */
export function detectForbiddenCalculatorClassNames(
  appContent: string,
  cssContent?: string
): string[] {
  const errors: string[] = []
  if (/\bclassName=["'][^"']*\bcalculator\b/i.test(appContent)) {
    errors.push('Uses className "calculator" — must use className="calc-shell"')
  }
  if (/\bclassName=["']display["']/i.test(appContent)) {
    errors.push('Uses className="display" — must use className="calc-display"')
  }
  if (/\bclassName=["']grid["']/i.test(appContent)) {
    errors.push('Uses className="grid" — must use className="calc-grid"')
  }
  if (cssContent) {
    if (/\.calculator\s*\{/.test(cssContent)) {
      errors.push('CSS uses .calculator — must use .calc-shell')
    }
    if (/\.display\s*\{/.test(cssContent) && !/\.calc-display\s*\{/.test(cssContent)) {
      errors.push('CSS uses .display — must use .calc-display')
    }
    if (/\.grid\s*\{/.test(cssContent) && !/\.calc-grid\s*\{/.test(cssContent)) {
      errors.push('CSS uses .grid — must use .calc-grid')
    }
  }
  return errors
}

export function validateCalculatorAppTsx(
  content: string,
  opts?: { rawContent?: string }
): CalculatorContractValidation {
  const sources = [content, opts?.rawContent].filter((s): s is string => Boolean(s?.trim()))
  const errors: string[] = [...detectForbiddenCalculatorClassNames(content)]

  if (sources.some((s) => /import\s+['"]\.\/App\.css['"]/i.test(s))) {
    errors.push("Must import './index.css' — do not import './App.css'")
  }
  if (!sources.some((s) => /import\s+['"]\.\/index\.css['"]/i.test(s))) {
    errors.push("Missing import './index.css'")
  }
  if (!/className=["'][^"']*calc-shell/.test(content)) {
    errors.push('Missing className="calc-shell" on root calculator wrapper')
  }
  if (!/className=["'][^"']*calc-display/.test(content)) {
    errors.push('Missing className="calc-display" for the display area')
  }
  if (!/className=["'][^"']*calc-grid/.test(content)) {
    errors.push('Missing className="calc-grid" on the keypad container')
  }
  if (!/className=["'][^"']*calc-btn/.test(content)) {
    errors.push('Missing buttons with className including calc-btn')
  }
  const hasDelete =
    /\bdel\s*[=:(]/i.test(content) ||
    /\bbackspace\b/i.test(content) ||
    /aria-label=["'][^"']*delete/i.test(content) ||
    />\s*(?:⌫|DEL|Delete)\s*</i.test(content)
  if (!hasDelete) {
    errors.push('Missing Delete/backspace button (del handler or aria-label Delete)')
  }
  const hasKeyboard =
    /useEffect\s*\(/.test(content) &&
    /(keydown|KeyboardEvent|addEventListener\s*\(\s*['"]keydown)/i.test(content)
  if (!hasKeyboard) {
    errors.push('Missing keyboard event handler (useEffect + keydown listener)')
  }
  if (hasCalculatorPlaceholderComments(content)) {
    errors.push('Contains placeholder/TODO/scaffold comments — implement full calculator logic')
  }

  return { ok: errors.length === 0, errors }
}

export function validateCalculatorIndexCss(
  content: string,
  _opts?: { rawBeforeNormalize?: string }
): CalculatorContractValidation {
  const normalized = normalizeCalculatorStylesheetContent(content).trim()
  const errors: string[] = [...detectForbiddenCalculatorClassNames('', normalized)]
  if (!/\.calc-shell\s*\{/.test(normalized)) {
    errors.push('Missing .calc-shell { ... } rule')
  }
  if (!/\.calc-display\s*\{/.test(normalized)) {
    errors.push('Missing .calc-display { ... } rule')
  }
  if (!/\.calc-grid\s*\{/.test(normalized)) {
    errors.push('Missing .calc-grid { ... } rule')
  }
  if (!/\.calc-btn\s*\{/.test(normalized)) {
    errors.push('Missing .calc-btn { ... } rule')
  }
  if (!/\.calc-grid\s*\{[^}]*display\s*:\s*grid/i.test(normalized)) {
    errors.push('Missing .calc-grid { display: grid; ... }')
  }
  if (!/@media\s*\(/.test(normalized)) {
    errors.push('Missing @media responsive rule for calculator layout')
  }
  if (!cssDeclaresMinHeightViewport(normalized)) {
    errors.push('Missing min-height: 100vh on html, body, or #root')
  }
  if (!cssDeclaresCalculatorPageCentering(normalized)) {
    errors.push(
      'Missing page centering — #root or body or .calc-root needs display:flex with align-items and justify-content center'
    )
  }
  const btnPx = calcBtnMinHeightPx(normalized)
  if (btnPx == null || btnPx < CALC_MIN_BUTTON_HEIGHT_PX) {
    errors.push(
      `.calc-btn must set min-height (or height) >= ${CALC_MIN_BUTTON_HEIGHT_PX}px`
    )
  }

  return { ok: errors.length === 0, errors }
}

export function buildCalculatorRegenerationPromptBlock(
  path: string,
  errors: string[]
): string {
  if (!errors.length) return ''
  return [
    '',
    'Your previous output was REJECTED before apply. Fix every issue below:',
    ...errors.map((e) => `- ${e}`),
    `Regenerate complete ${path} that passes all rules.`,
  ].join('\n')
}

export function validateCalculatorUiFiles(opts: {
  appContent?: string
  cssContent?: string
  objective: string
}): CalculatorContractValidation {
  if (!isCalculatorUiObjective(opts.objective)) {
    return { ok: true, errors: [] }
  }
  const errors: string[] = []
  if (opts.appContent) {
    const app = validateCalculatorAppTsx(opts.appContent)
    errors.push(...app.errors)
  }
  if (opts.cssContent) {
    const css = validateCalculatorIndexCss(opts.cssContent)
    errors.push(...css.errors)
  }
  if (opts.appContent && opts.cssContent) {
    errors.push(...detectForbiddenCalculatorClassNames(opts.appContent, opts.cssContent))
  }
  return { ok: errors.length === 0, errors: [...new Set(errors)] }
}

export function buildCalculatorCssOnlyUiFixPrompt(
  baseObjective: string,
  result: { checks: TaskRequirementCheck[]; missingRequired: string[] }
): string {
  const missing = result.checks.filter((c) => c.required && !c.passed)
  const lines = missing.map((c) => `- ${c.label}${c.detail ? ` (${c.detail})` : ''}`)

  return `${baseObjective.split('\n\nOutcome verification')[0].trim()}

Build passed and App.tsx markup is valid — UI verification failed on layout/CSS only.

Repair src/index.css ONLY (fullContent for index.css). Do NOT regenerate or rewrite src/App.tsx unless a check explicitly says App classes are missing.

Failed checks:
${lines.join('\n')}

${calculatorIndexCssContractPromptBlock()}

Ensure the live preview centers .calc-shell (via #root or body flex center) and .calc-grid uses display:grid with grid-template-columns.`
}

export function buildUiFixRepairPrompt(
  baseObjective: string,
  result: {
    checks: TaskRequirementCheck[]
    missingRequired: string[]
    technical?: { buildPassed: boolean }
  },
  opts?: { appContent?: string; taskStatus?: string }
): string {
  if (
    opts?.taskStatus &&
    result.technical?.buildPassed &&
    shouldRepairCalculatorCssOnly({
      result: {
        checks: result.checks,
        technical: { buildPassed: result.technical.buildPassed },
      },
      appContent: opts.appContent,
      objective: baseObjective,
      taskStatus: opts.taskStatus,
    })
  ) {
    return buildCalculatorCssOnlyUiFixPrompt(baseObjective, result)
  }

  const missing = result.checks.filter((c) => c.required && !c.passed)
  const lines = missing.map((c) => `- ${c.label}${c.detail ? ` (${c.detail})` : ''}`)
  const missingSelectors = missing
    .map((c) => c.detail)
    .filter((d) => d && /\.calc-|calc-shell|calc-display|calc-grid|calc-btn/i.test(d))

  return `${baseObjective.split('\n\nOutcome verification')[0].trim()}

Build passed, but UI verification failed. Update src/App.tsx and src/index.css to satisfy these exact missing selectors/classes:

${lines.join('\n')}

Required calculator class contract (exact names only):
${CALCULATOR_UI_CLASS_NAMES.map((c) => `- ${c}`).join('\n')}

${calculatorAppTsxContractPromptBlock()}

${calculatorIndexCssContractPromptBlock()}

${missingSelectors.length ? `Verifier hints:\n${missingSelectors.map((h) => `- ${h}`).join('\n')}` : ''}

Do NOT keep generic .calculator / .display / .grid classes. Apply fullContent for App.tsx and index.css if needed.`
}

/** True when outcome failure is UI-only (build already passed). */
export function shouldRetryUiFixNotNoProgress(opts: {
  taskStatus: string
  buildPassed: boolean
}): boolean {
  return opts.buildPassed && opts.taskStatus === 'needs_ui_fix'
}

/** Do not roll back or emit "no measurable progress" for verifier tooling failures. */
export function shouldSuppressNoProgressRollback(opts: {
  taskStatus: string
  buildPassed: boolean
}): boolean {
  if (!opts.buildPassed) return false
  if (opts.taskStatus === 'verifier_error') return true
  if (opts.taskStatus === 'partial_pass_static_verification') return true
  return shouldRetryUiFixNotNoProgress(opts)
}

export function isOutcomeVerificationSatisfied(opts: {
  taskStatus: string
  buildPassed: boolean
}): boolean {
  const { taskStatus, buildPassed } = opts
  if (taskStatus === 'requirements_met' || taskStatus === 'not_applicable') return true
  if (taskStatus === 'partial_pass_static_verification') return true
  if (taskStatus === 'verifier_error' && buildPassed) return true
  return false
}
