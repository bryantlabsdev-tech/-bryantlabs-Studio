/**
 * Generalized UI-only / CSS-only repair routing (not calculator-specific).
 */

import type { TaskRequirementCheck } from '@/lib/agent/task-verification/types'
import { shouldRepairCalculatorCssOnly } from '@/lib/agent/calculator-ui-contract'
import { parseEditConstraints } from '@/lib/agent/edit-constraints'

const SOFT_DOM_PREFIX = 'preview_'

/** Build passed; only soft DOM / presentation checks failed. */
export function shouldRepairUiOnly(opts: {
  objective: string
  taskStatus: string
  buildPassed: boolean
  checks: TaskRequirementCheck[]
  appContent?: string
}): boolean {
  if (!opts.buildPassed) return false
  if (
    opts.taskStatus !== 'needs_ui_fix' &&
    opts.taskStatus !== 'partially_met' &&
    opts.taskStatus !== 'failed_verification'
  ) {
    return false
  }

  const constraints = parseEditConstraints(opts.objective)
  if (constraints.cssOnly || constraints.uiOnly) return true

  const calc = shouldRepairCalculatorCssOnly({
    result: {
      checks: opts.checks,
      technical: { buildPassed: opts.buildPassed },
    },
    appContent: opts.appContent,
    objective: opts.objective,
    taskStatus: opts.taskStatus,
  })
  if (calc) return true

  const failed = opts.checks.filter((c) => c.required && !c.passed)
  if (!failed.length) return false
  return failed.every((c) => c.id.startsWith(SOFT_DOM_PREFIX))
}

export function buildUiOnlyRepairPrompt(objective: string): string {
  const constraints = parseEditConstraints(objective)
  const styleTargets =
    constraints.allowedPaths?.filter((p) => /\.(css|scss|sass|less)$/i.test(p)) ?? [
      'src/index.css',
    ]
  return `
UI-ONLY REPAIR (mandatory):
- The app builds successfully; only visual/layout presentation needs adjustment.
- Edit stylesheet(s) first: ${styleTargets.join(', ')}
- Do NOT regenerate or rewrite src/App.tsx or business logic unless a check explicitly requires missing App classes.
- User objective: ${objective.slice(0, 400)}`
}

export function preferredUiOnlyEditPaths(objective: string): string[] {
  const c = parseEditConstraints(objective)
  if (c.allowedPaths?.length) return c.allowedPaths
  return ['src/index.css']
}
