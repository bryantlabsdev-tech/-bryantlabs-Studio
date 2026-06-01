import { verifyCalculatorUpgrade } from '@/lib/agent/task-verification/calculator-upgrade'
import type { DomainPack } from '@/lib/agent/domain-packs/types'
import type { TaskRequirement } from '@/lib/agent/task-verification/types'
const REQUIREMENTS: TaskRequirement[] = [
  { id: 'remove_old_two_input_form', label: 'Remove old two-input form', type: 'code', required: true },
  { id: 'add_real_keypad', label: 'Real keypad grid', type: 'code', required: true },
  { id: 'add_display', label: 'Calculator display', type: 'code', required: true },
  { id: 'add_digits_0_to_9', label: 'Digit buttons 0–9', type: 'code', required: true },
  { id: 'add_decimal_button', label: 'Decimal button', type: 'code', required: true },
  { id: 'add_operators', label: 'Operator buttons', type: 'code', required: true },
  { id: 'add_equals_button', label: 'Equals handling', type: 'code', required: true },
  { id: 'add_clear_button', label: 'Clear handling', type: 'code', required: true },
  { id: 'add_delete_button', label: 'Delete / backspace', type: 'code', required: true },
  { id: 'add_expression_state', label: 'Expression / display state', type: 'code', required: true },
  { id: 'add_keyboard_support', label: 'Keyboard support', type: 'code', required: false },
  { id: 'add_modern_layout', label: 'Modern calculator layout', type: 'code', required: true },
  { id: 'update_styles', label: 'Calculator styles (grid, buttons, display)', type: 'css', required: true },
  { id: 'preview_keypad_visible', label: 'Keypad rendered (DOM)', type: 'dom', required: true },
  { id: 'preview_operators_visible', label: 'Operators rendered (DOM)', type: 'dom', required: true },
  { id: 'preview_old_placeholders_removed', label: 'Old input placeholders removed (DOM)', type: 'dom', required: true },
  { id: 'preview_display_visible', label: 'Calculator display visible (DOM)', type: 'dom', required: true },
  { id: 'preview_button_count_reasonable', label: 'Button count reasonable (DOM)', type: 'dom', required: true },
  { id: 'preview_layout_changed', label: 'Styled calculator layout (DOM)', type: 'dom', required: true },
  { id: 'preview_calc_container_card', label: 'Calculator card/container visible', type: 'dom', required: true },
  { id: 'preview_calc_display_prominent', label: 'Display area prominent (.calc-display)', type: 'dom', required: true },
  { id: 'preview_calc_css_grid', label: 'Keypad in CSS grid (not one row)', type: 'dom', required: true },
  { id: 'preview_calc_centered', label: 'Calculator centered on page', type: 'dom', required: true },
  { id: 'preview_calc_button_sizing', label: 'Buttons reasonably sized (not tiny defaults)', type: 'dom', required: true },
  { id: 'preview_calc_responsive_rules', label: 'Responsive/mobile CSS (@media)', type: 'dom', required: true },
]

const CALCULATOR_FORBIDDEN_STALE = [
  'counter-shell',
  'counter-display',
  'counter-actions',
  'counter-btn',
] as const

export const calculatorPack: DomainPack = {
  id: 'calculator',
  appIntent: 'calculator',
  profileId: 'calculator_upgrade',
  outcomeChecklistId: 'calculator_upgrade',
  requiredClassNames: ['calc-shell', 'calc-display', 'calc-grid', 'calc-btn'],
  forbiddenClassNames: CALCULATOR_FORBIDDEN_STALE,
  forbiddenComponentPaths: [],
  detect(objective) {
    const t = objective.toLowerCase()
    if (/\bcounter\b/.test(t) && !/\bcalculator\b/.test(t)) {
      return { confidence: 0, reason: null }
    }
    const strongSignals = [
      /\bcalculator\b/.test(t),
      /\bkeypad\b/.test(t),
      /\bequals\b/.test(t),
      /\bexpression\b/.test(t),
      /\barithmetic\b/.test(t),
    ].filter(Boolean).length
    if (strongSignals >= 2) return { confidence: 0.96, reason: 'strong calculator signals' }
    if (/\bcalculator app\b/.test(t)) return { confidence: 0.92, reason: 'explicit calculator app' }
    return { confidence: 0, reason: null }
  },
  extractRequirements(objective) {
    const wantsKeyboard =
      /\bkeyboard\b/i.test(objective) ||
      /\bshortcut/i.test(objective) ||
      /\bkey(?:down|press)/i.test(objective)
    return REQUIREMENTS.map((r) =>
      r.id === 'add_keyboard_support' ? { ...r, required: wantsKeyboard } : { ...r }
    )
  },
  verify(ctx) {
    return verifyCalculatorUpgrade(ctx)
  },
  retryHint() {
    return (
      'Use exact calculator classes: calc-shell, calc-display, calc-grid, calc-btn in App.tsx; ' +
      'matching .calc-shell, .calc-display, .calc-grid { display: grid }, .calc-btn, and @media in index.css. ' +
      'Do not use generic .calculator, .display, or .grid class names.'
    )
  },
}
