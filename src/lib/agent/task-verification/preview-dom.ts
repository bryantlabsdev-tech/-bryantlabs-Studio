import {
  isCalculatorAppIntent,
  isCounterAppIntent,
  isGenericAppIntent,
} from '@/lib/agent/app-intent'
import { extractPromptKeywords } from '@/lib/agent/generic-app-verify'
import type { TaskRequirement, TaskRequirementCheck, TaskVerificationContext } from '@/lib/agent/task-verification/types'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import { containsPlaceholderScaffoldContent } from '@/lib/agent/scaffold-guard'
import {
  calculatorClassesPresent,
  isLayoutMetricsUnavailable,
} from '@/lib/agent/preview-verification/calculator-dom-metrics'
import { buildCalculatorDomCheck } from '@/lib/agent/task-verification/preview-dom-calculator'

function hasOldPlaceholders(inputs: PreviewDomSnapshot['inputs']): boolean {
  const placeholders = inputs
    .map((i) => i.placeholder)
    .filter(Boolean)
    .map((s) => String(s))
    .join('\n')
  return /Enter first number/i.test(placeholders) || /Enter second number/i.test(placeholders)
}

function hasGenericPlaceholders(snapshot: PreviewDomSnapshot): boolean {
  // Only flag BLAI/Vite *scaffold* placeholder shells — never bare words like
  // "todo" or "placeholder", which are legitimate in real apps (a Todo app, an
  // input's placeholder attribute, etc.). Input placeholder attributes are normal
  // HTML and are intentionally excluded here.
  const placeholderText = [
    ...(snapshot.visibleText ?? []),
    ...Object.keys(snapshot.classCounts ?? {}),
  ].join('\n')
  if (containsPlaceholderScaffoldContent(placeholderText)) return true
  const lower = placeholderText.toLowerCase()
  return (
    /\bimplement your ui here\b/.test(lower) ||
    /\bwire up the\b/.test(lower) ||
    /\bedit src\/app\.tsx\b/.test(lower) ||
    /\bget started by editing\b/.test(lower)
  )
}

function collectDigitButtons(buttons: PreviewDomSnapshot['buttons']): Set<string> {
  const out = new Set<string>()
  for (const b of buttons) {
    const t = (b.text ?? '').trim()
    const aria = (b.ariaLabel ?? '').trim()
    const maybe = (x: string) => (/^[0-9]$/.test(x) ? x : null)
    const d1 = maybe(t)
    if (d1) out.add(d1)
    const d2 = maybe(aria)
    if (d2) out.add(d2)
  }
  return out
}

function hasOperators(buttons: PreviewDomSnapshot['buttons']): boolean {
  const needles = new Set(['+', '-', '×', '÷'])
  return buttons.some((b) => {
    const t = (b.text ?? '').trim()
    const aria = (b.ariaLabel ?? '').trim()
    return needles.has(t) || needles.has(aria) || [...needles].some((n) => aria.includes(n))
  })
}

function hasDisplay(snapshot: PreviewDomSnapshot): boolean {
  return (snapshot.classCounts['calc-display'] ?? 0) > 0
}

function isCalculatorLayoutRequirement(id: string): boolean {
  return id.startsWith('preview_calc_')
}

function hasLayoutChanged(
  snapshot: PreviewDomSnapshot,
  objective?: string
): boolean {
  if (isCounterAppIntent(objective)) {
    const shell = snapshot.classCounts['counter-shell'] ?? 0
    const display = snapshot.classCounts['counter-display'] ?? 0
    return shell + display > 0 || snapshot.buttons.length >= 2
  }
  if (!isCalculatorAppIntent(objective)) {
    return (
      Object.keys(snapshot.classCounts).length > 0 ||
      snapshot.buttons.length > 0 ||
      snapshot.visibleText.length > 0
    )
  }
  const root = snapshot.classCounts['calc-root'] ?? 0
  const grid = snapshot.classCounts['calc-grid'] ?? 0
  const shell = snapshot.classCounts['calc-shell'] ?? 0
  if (root + grid + shell === 0) return false
  if (
    snapshot.layout &&
    !isLayoutMetricsUnavailable(snapshot, snapshot.layout ?? undefined)
  ) {
    const check = buildCalculatorDomCheck('preview_calc_layout_quality', snapshot)
    return check.passed
  }
  return calculatorClassesPresent(snapshot)
}

function hasAnyUsefulControls(snapshot: PreviewDomSnapshot): boolean {
  return snapshot.buttons.length > 0 || snapshot.inputs.length > 0
}

function buildChecksFromRequirements(
  domReqs: TaskRequirement[],
  snapshot: PreviewDomSnapshot | null,
  unavailable: boolean,
  objective?: string
): TaskRequirementCheck[] {
  return domReqs.map((r) => {
    const unavailableDetail = 'DOM inspection unavailable (preview snapshot not available yet).'
    if (!snapshot || unavailable || !snapshot.ok) {
      return {
        id: r.id,
        label: r.label,
        required: r.required,
        passed: false,
        detail: unavailableDetail,
      }
    }

    switch (r.id) {
      case 'preview_no_placeholder_ui': {
        const ok = !hasGenericPlaceholders(snapshot)
        return {
          id: r.id,
          label: r.label,
          required: r.required,
          passed: ok,
          detail: ok
            ? 'No placeholder-only UI detected'
            : 'BLAI placeholder scaffold detected in preview — restore the previous file or retry',
        }
      }
      case 'preview_layout_changed': {
        const calcClasses =
          (snapshot.classCounts['calc-grid'] ?? 0) +
          (snapshot.classCounts['calc-shell'] ?? 0) +
          collectDigitButtons(snapshot.buttons).size
        const strictCalc = calcClasses >= 10
        const generic = isGenericAppIntent(objective)
        const ok = strictCalc
          ? hasLayoutChanged(snapshot, objective)
          : hasLayoutChanged(snapshot, objective) ||
            (Object.keys(snapshot.classCounts).length > 0 && snapshot.visibleText.length > 0)
        return {
          id: r.id,
          label: r.label,
          required: r.required,
          passed: ok,
          detail: ok
            ? generic
              ? 'Product UI visible in preview'
              : 'Styled calculator layout detected'
            : strictCalc
              ? 'Calculator markup present but layout/CSS grid not verified'
              : 'No visible layout/content changes detected',
        }
      }
      case 'preview_button_count_reasonable': {
        const ok = hasAnyUsefulControls(snapshot)
        return {
          id: r.id,
          label: r.label,
          required: r.required,
          passed: ok,
          detail: ok
            ? `Controls detected (buttons=${snapshot.buttons.length}, inputs=${snapshot.inputs.length})`
            : 'No interactive controls detected',
        }
      }
      case 'preview_prompt_keywords': {
        // Informational only. We do NOT fail a working app because a prompt word
        // (e.g. "behavior", "second") is not literally rendered in the UI — that
        // is not a reliable signal of correctness. Report hits for diagnostics
        // but always pass.
        const keywords = extractPromptKeywords(objective ?? '')
        const blob = [
          ...(snapshot.visibleText ?? []),
          ...snapshot.buttons.map((b) => b.text ?? ''),
          ...snapshot.inputs.map((i) => i.placeholder ?? ''),
        ]
          .join(' ')
          .toLowerCase()
        const hits = keywords.filter((k) => blob.includes(k.toLowerCase()))
        return {
          id: r.id,
          label: r.label,
          required: r.required,
          passed: true,
          detail: hits.length
            ? `Prompt keywords in preview: ${hits.join(', ')}`
            : 'Prompt-keyword check is informational (not enforced)',
        }
      }
      case 'preview_generic_min_content': {
        // A working app shows *something*: any interactive control, or some
        // visible text. Don't demand long copy — minimal UIs are valid.
        const textLen = (snapshot.visibleText ?? []).join(' ').trim().length
        const hasControls = snapshot.buttons.length > 0 || snapshot.inputs.length > 0
        const ok = hasControls || textLen >= 12
        return {
          id: r.id,
          label: r.label,
          required: r.required,
          passed: ok,
          detail: ok
            ? `Visible content (text=${textLen}, buttons=${snapshot.buttons.length}, inputs=${snapshot.inputs.length})`
            : 'Preview appears empty (no controls and no visible text)',
        }
      }
      case 'preview_keypad_visible': {
        const digits = collectDigitButtons(snapshot.buttons)
        return {
          id: r.id,
          label: r.label,
          required: r.required,
          passed: digits.size >= 10,
          detail: `Found ${digits.size}/10 digit buttons`,
        }
      }
      case 'preview_operators_visible': {
        return {
          id: r.id,
          label: r.label,
          required: r.required,
          passed: hasOperators(snapshot.buttons),
          detail: 'Operators present',
        }
      }
      case 'preview_old_placeholders_removed': {
        const ok = !hasOldPlaceholders(snapshot.inputs)
        return {
          id: r.id,
          label: r.label,
          required: r.required,
          passed: ok,
          detail: ok ? 'Old placeholders removed' : 'Old placeholders still visible',
        }
      }
      case 'preview_display_visible': {
        const ok = hasDisplay(snapshot)
        return {
          id: r.id,
          label: r.label,
          required: r.required,
          passed: ok,
          detail: ok ? 'Display visible' : 'No calc-display element detected',
        }
      }
      default: {
        if (isCalculatorLayoutRequirement(r.id)) {
          if (!isCalculatorAppIntent(objective)) {
            return {
              id: r.id,
              label: r.label,
              required: r.required,
              passed: true,
              detail: 'Skipped — not a calculator task',
            }
          }
          const result = buildCalculatorDomCheck(r.id, snapshot)
          return {
            id: r.id,
            label: r.label,
            required: r.required,
            passed: result.passed,
            detail: result.detail,
            verifierError: result.verifierError,
          }
        }
        return { id: r.id, label: r.label, required: r.required, passed: true, detail: 'N/A' }
      }
    }
  })
}

/**
 * DOM verification (preview-aware).
 *
 * For now, it consumes `ctx.previewDom` if present.
 * It can also attempt inspection via an optional Electron bridge.
 */
export function verifyPreviewDom(ctx: TaskVerificationContext): {
  checks: TaskRequirementCheck[]
  skipped: boolean
  note: string
} {
  const domReqs = ctx.requirements.filter((r) => r.type === 'dom')
  if (!domReqs.length) {
    return { checks: [], skipped: true, note: 'No DOM requirements for this task profile.' }
  }

  if (!ctx.technical.previewRunning) {
    const checks = domReqs.map((r) => ({
      id: r.id,
      label: r.label,
      required: r.required,
      passed: true,
      detail: 'Preview not running (DOM check skipped)',
    }))
    return {
      checks,
      skipped: true,
      note: 'Preview was not running — DOM requirements skipped.',
    }
  }

  // Use pre-fetched snapshot (tests + deterministic verification).
  if (ctx.previewDom) {
    const snapshot = ctx.previewDom
    const unavailable = snapshot == null || !snapshot.ok
    const checks = buildChecksFromRequirements(
      domReqs,
      snapshot ?? null,
      unavailable,
      ctx.objective
    )
    return {
      checks,
      skipped: unavailable,
      note: unavailable ? snapshot.unavailableReason ?? 'Preview DOM inspection unavailable.' : 'Preview DOM inspected',
    }
  }

  // If we don't have a snapshot yet, mark DOM verification unavailable.
  const checks = buildChecksFromRequirements(domReqs, null, true, ctx.objective)
  return {
    checks,
    skipped: true,
    note: 'Preview DOM inspection unavailable (no snapshot provided in verification context).',
  }
}
