import type { DomainPack } from '@/lib/agent/domain-packs/types'
import type { TaskRequirement, TaskRequirementCheck, TaskVerificationContext } from '@/lib/agent/task-verification/types'
const COUNTER_REQUIREMENTS: TaskRequirement[] = [
  { id: 'counter_increment', label: 'Increment control', type: 'code', required: true },
  { id: 'counter_decrement', label: 'Decrement control', type: 'code', required: true },
  { id: 'counter_reset', label: 'Reset control', type: 'code', required: true },
  { id: 'counter_display', label: 'Visible count display', type: 'code', required: true },
  { id: 'counter_styles', label: 'Counter layout styles', type: 'css', required: true },
  { id: 'preview_layout_changed', label: 'Counter layout visible (DOM)', type: 'dom', required: true },
  { id: 'preview_button_count_reasonable', label: 'Counter controls rendered (DOM)', type: 'dom', required: true },
  { id: 'preview_no_placeholder_ui', label: 'No placeholder-only UI', type: 'dom', required: true },
]

const CALCULATOR_STALE_CLASSES = [
  'calc-shell',
  'calc-display',
  'calc-grid',
  'calc-btn',
] as const

const CALCULATOR_STALE_COMPONENTS = [
  'NumberButton.tsx',
  'OperatorButton.tsx',
  'ResultDisplay.tsx',
  'ButtonContainer.tsx',
] as const

function verifyCounterApp(ctx: TaskVerificationContext): TaskRequirementCheck[] {
  const app = ctx.fileContents['src/App.tsx'] ?? ctx.fileContents['src/app.tsx'] ?? ''
  const css = ctx.fileContents['src/index.css'] ?? ctx.fileContents['src/app.css'] ?? ''
  const checks: TaskRequirementCheck[] = []

  const codeRules: Array<{ id: string; label: string; ok: boolean; detail: string }> = [
    {
      id: 'counter_increment',
      label: 'Increment control',
      ok: /setCount\s*\(\s*\(?\s*c\s*=>\s*c\s*\+\s*1|setCount\s*\(\s*[^)]*\+\s*1/.test(app),
      detail: 'Increment handler',
    },
    {
      id: 'counter_decrement',
      label: 'Decrement control',
      ok: /setCount\s*\(\s*\(?\s*c\s*=>\s*c\s*-\s*1|setCount\s*\(\s*[^)]*-\s*1/.test(app),
      detail: 'Decrement handler',
    },
    {
      id: 'counter_reset',
      label: 'Reset control',
      ok: /setCount\s*\(\s*0\s*\)/.test(app),
      detail: 'Reset to zero',
    },
    {
      id: 'counter_display',
      label: 'Visible count display',
      ok: /counter-display/.test(app) && /\{count\}/.test(app),
      detail: 'counter-display shows count',
    },
    {
      id: 'counter_styles',
      label: 'Counter layout styles',
      ok: /\.counter-shell/.test(css) && /\.counter-display/.test(css),
      detail: 'counter-shell and counter-display in CSS',
    },
  ]

  for (const r of codeRules) {
    const req = COUNTER_REQUIREMENTS.find((x) => x.id === r.id)
    checks.push({
      id: r.id,
      label: req?.label ?? r.label,
      required: true,
      passed: r.ok,
      detail: r.ok ? r.detail : `Missing: ${r.detail}`,
    })
  }

  for (const stale of CALCULATOR_STALE_CLASSES) {
    if (new RegExp(stale.replace('-', '\\-')).test(app) || new RegExp(stale).test(css)) {
      checks.push({
        id: `no_stale_${stale}`,
        label: `No stale ${stale}`,
        required: true,
        passed: false,
        detail: `Calculator class ${stale} must not appear in counter app`,
      })
    }
  }

  return checks
}

export const counterPack: DomainPack = {
  id: 'counter',
  appIntent: 'counter',
  profileId: 'counter_basic',
  outcomeChecklistId: 'counter_app',
  requiredClassNames: ['counter-shell', 'counter-display', 'counter-actions', 'counter-btn'],
  forbiddenClassNames: CALCULATOR_STALE_CLASSES,
  forbiddenComponentPaths: CALCULATOR_STALE_COMPONENTS,
  detect(objective) {
    const t = objective.toLowerCase()
    if (/\bcalculator\b/.test(t)) return { confidence: 0, reason: null }
    if (/\bcounter\s+app\b/.test(t)) {
      return { confidence: 0.96, reason: 'explicit counter app' }
    }
    if (/\bfrom\s+scratch\b/.test(t) && /\bcounter\b/.test(t)) {
      return { confidence: 0.94, reason: 'counter from scratch' }
    }
    if (/\b(tally|click)\s+counter\b/.test(t)) {
      return { confidence: 0.95, reason: 'explicit counter domain phrase' }
    }
    if (/\bcounter\b/.test(t) && /\b(increment|decrement|reset|simple)\b/.test(t)) {
      return { confidence: 0.92, reason: 'counter with controls' }
    }
    return { confidence: 0, reason: null }
  },
  extractRequirements() {
    return COUNTER_REQUIREMENTS.map((r) => ({ ...r }))
  },
  verify(ctx) {
    return verifyCounterApp(ctx)
  },
  retryHint() {
    return (
      'Use counter classes: counter-shell, counter-display, counter-actions, counter-btn in App.tsx. ' +
      'Do not use calc-* classes or calculator components (NumberButton, operators, keypad).'
    )
  },
}
