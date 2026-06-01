import { cssDeclaresCalculatorPageCentering } from '@/lib/agent/calculator-ui-contract'
import type { TaskRequirementCheck, TaskVerificationContext } from '@/lib/agent/task-verification/types'

function pickAppContent(ctx: TaskVerificationContext): string {
  const entry = Object.entries(ctx.fileContents).find(([p]) =>
    /(^|\/)app\.(tsx|jsx)$/i.test(p.replace(/\\/g, '/'))
  )
  return entry?.[1] ?? ''
}

function pickCssContent(ctx: TaskVerificationContext): string {
  const entry = Object.entries(ctx.fileContents).find(([p]) =>
    /index\.css$|app\.css$/i.test(p.replace(/\\/g, '/'))
  )
  return entry?.[1] ?? ''
}

function hasOldTwoInputCalculator(app: string): boolean {
  if (/Enter first number|Enter second number/i.test(app)) return true
  if (/\bnum1\b|\bnum2\b/.test(app) && /useState\s*\(\s*['"]/.test(app)) return true
  if (/handleAddition|handleSubtraction/i.test(app) && !/calc-grid|keypad|inputDigit/i.test(app)) {
    return true
  }
  if (/type\s*=\s*['"]number['"]/.test(app) && /placeholder/i.test(app) && !/calc-grid/i.test(app)) {
    return true
  }
  return false
}

function countDigitButtons(app: string): number {
  const patterns = [
    />\s*([0-9])\s*</g,
    /inputDigit\s*\(\s*['"]([0-9])['"]/g,
    /onClick=\{[^}]*['"]([0-9])['"]/g,
  ]
  const found = new Set<string>()
  for (const re of patterns) {
    let m: RegExpExecArray | null
    const r = new RegExp(re.source, re.flags)
    while ((m = r.exec(app))) {
      if (m[1]) found.add(m[1])
    }
  }
  return found.size
}

function checkAppRequirement(id: string, app: string): TaskRequirementCheck {
  switch (id) {
    case 'remove_old_two_input_form':
      return {
        id,
        label: 'Remove old two-input form',
        required: true,
        passed: !hasOldTwoInputCalculator(app),
        detail: hasOldTwoInputCalculator(app)
          ? 'Old num1/num2 or placeholder inputs still present'
          : 'Old two-input UI removed',
      }
    case 'add_real_keypad': {
      const grid =
        /calc-grid|keypad|grid-template|display:\s*grid/i.test(app) ||
        (app.match(/<button/gi)?.length ?? 0) >= 10
      return {
        id,
        label: 'Real keypad grid',
        required: true,
        passed: grid && !hasOldTwoInputCalculator(app),
        detail: grid ? 'Keypad/grid pattern found' : 'No keypad grid detected',
      }
    }
    case 'add_display': {
      const ok = /className=["'][^"']*calc-display/.test(app)
      return {
        id,
        label: 'Calculator display',
        required: true,
        passed: ok,
        detail: ok ? '.calc-display found' : 'Missing className="calc-display"',
      }
    }
    case 'add_digits_0_to_9': {
      const n = countDigitButtons(app)
      return {
        id,
        label: 'Digit buttons 0–9',
        required: true,
        passed: n >= 10,
        detail: `Found ${n}/10 digit controls`,
      }
    }
    case 'add_decimal_button':
      return {
        id,
        label: 'Decimal button',
        required: true,
        passed: /inputDigit\s*\(\s*['"]\.['"]|>\s*\.\s*</.test(app),
        detail: 'Decimal input',
      }
    case 'add_operators':
      return {
        id,
        label: 'Operator buttons',
        required: true,
        passed: /[+\-×÷*/]|pickOp|setOperator|pendingOp/i.test(app),
        detail: 'Operators',
      }
    case 'add_equals_button':
      return {
        id,
        label: 'Equals handling',
        required: true,
        passed: /equals|=\s*<\/button|onClick=\{equals|applyPending/i.test(app),
        detail: 'Equals',
      }
    case 'add_clear_button':
      return {
        id,
        label: 'Clear handling',
        required: true,
        passed: /clearAll|>\s*C\s*</i.test(app) || /Clear/i.test(app),
        detail: 'Clear',
      }
    case 'add_delete_button':
      return {
        id,
        label: 'Delete / backspace',
        required: true,
        passed: /\bdel\b|Backspace|>\s*DEL\s*</i.test(app),
        detail: 'Delete',
      }
    case 'add_expression_state':
      return {
        id,
        label: 'Expression / display state',
        required: true,
        passed: /useState/.test(app) && /display|expression|current/i.test(app),
        detail: 'Display/expression state',
      }
    case 'add_keyboard_support':
      return {
        id,
        label: 'Keyboard support',
        required: false,
        passed: /keydown|KeyboardEvent|addEventListener\s*\(\s*['"]keydown/i.test(app),
        detail: 'Keyboard handlers',
      }
    case 'add_modern_layout':
      return {
        id,
        label: 'Modern calculator layout',
        required: true,
        passed: /calc-shell|calc-root|calc-grid|className=["'][^"']*calc/i.test(app),
        detail: 'Modern layout classes',
      }
    default:
      return { id, label: id, required: true, passed: true, detail: 'N/A' }
  }
}

function checkCssRequirement(id: string, css: string): TaskRequirementCheck {
  switch (id) {
    case 'update_styles': {
      const shell = /\.calc-shell\s*\{/.test(css)
      const grid = /\.calc-grid\s*\{[^}]*display\s*:\s*grid/i.test(css)
      const btn = /\.calc-btn\s*\{/.test(css)
      const display = /\.calc-display\s*\{/.test(css)
      const centered = cssDeclaresCalculatorPageCentering(css)
      const responsive = /@media\s*\(/.test(css)
      const forbidden =
        /\.calculator\s*\{/.test(css) ||
        (/\.display\s*\{/.test(css) && !/\.calc-display\s*\{/.test(css)) ||
        (/\.grid\s*\{/.test(css) && !/\.calc-grid\s*\{/.test(css))
      const passed = shell && grid && btn && display && centered && responsive && !forbidden
      return {
        id,
        label: 'Calculator styles',
        required: true,
        passed,
        detail: [
          shell ? '.calc-shell' : 'no .calc-shell',
          display ? '.calc-display' : 'no .calc-display',
          grid ? '.calc-grid+grid' : 'no .calc-grid display:grid',
          btn ? '.calc-btn' : 'no .calc-btn',
          centered ? 'centered' : 'not centered',
          responsive ? '@media' : 'no @media',
          forbidden ? 'forbidden generic selectors' : '',
        ]
          .filter(Boolean)
          .join(', '),
      }
    }
    default:
      return { id, label: id, required: true, passed: true }
  }
}

/** Semantic + CSS verification for calculator upgrade tasks. */
export function verifyCalculatorUpgrade(ctx: TaskVerificationContext): TaskRequirementCheck[] {
  const app = pickAppContent(ctx)
  const css = pickCssContent(ctx)
  const checks: TaskRequirementCheck[] = []

  for (const req of ctx.requirements) {
    if (req.type === 'code') {
      checks.push(checkAppRequirement(req.id, app))
    } else if (req.type === 'css') {
      checks.push(checkCssRequirement(req.id, css))
    }
    // DOM requirements are verified in verifyPreviewDom (computed layout metrics).
  }

  // Fix labels from requirements
  const labelById = new Map(ctx.requirements.map((r) => [r.id, r.label]))
  return checks.map((c) => ({ ...c, label: labelById.get(c.id) ?? c.label }))
}
