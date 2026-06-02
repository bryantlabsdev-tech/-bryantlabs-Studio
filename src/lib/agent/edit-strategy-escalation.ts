import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'

export type RunEditStrategyLevel =
  | 'surgical'
  | 'full_regeneration'
  | 'deterministic_template'
  | 'escalate'

const ORDER: RunEditStrategyLevel[] = [
  'surgical',
  'full_regeneration',
  'deterministic_template',
  'escalate',
]

export interface RunStrategyAdvanceResult {
  next: RunEditStrategyLevel
  message: string
  objectiveSuffix: string
  preferDeterministicTemplate: boolean
}

/**
 * Minimum surgical repair attempts before we escalate to a whole-file regen.
 * Surgical repair (find+replace on the failing lines) is the safest edit; a
 * premature full regeneration can clobber otherwise-working code. We only move
 * to `full_regeneration` after surgical repair has genuinely failed repeatedly.
 */
export const MIN_SURGICAL_ATTEMPTS_BEFORE_FULL_REGEN = 2

export function advanceRunEditStrategy(
  current: RunEditStrategyLevel,
  objective: string,
  opts?: { surgicalAttempts?: number; minSurgicalAttempts?: number }
): RunStrategyAdvanceResult {
  const minSurgical =
    opts?.minSurgicalAttempts ?? MIN_SURGICAL_ATTEMPTS_BEFORE_FULL_REGEN
  const surgicalAttempts = opts?.surgicalAttempts ?? Number.POSITIVE_INFINITY

  // Keep repairing surgically until we've tried it enough times. This protects
  // working code from being overwritten by an early full rewrite.
  if (current === 'surgical' && surgicalAttempts < minSurgical) {
    return {
      next: 'surgical',
      message: `Retrying surgical repair (attempt ${surgicalAttempts + 1} of ${minSurgical})`,
      objectiveSuffix:
        '\n\nFix only the specific lines causing the failure with find+replace edits. Do not rewrite whole files.',
      preferDeterministicTemplate: false,
    }
  }

  const idx = ORDER.indexOf(current)
  const next = ORDER[Math.min(idx + 1, ORDER.length - 1)]

  if (next === 'escalate') {
    return {
      next,
      message: 'Edit strategies exhausted — needs your help',
      objectiveSuffix: '',
      preferDeterministicTemplate: false,
    }
  }

  if (next === 'full_regeneration') {
    return {
      next,
      message: 'Escalating to full component regeneration',
      objectiveSuffix:
        '\n\nUse full file replacement on src/App.tsx (fullContent + allowFullRewrite: true). Do not use tiny surgical edits.',
      preferDeterministicTemplate: false,
    }
  }

  if (next === 'deterministic_template') {
    return {
      next,
      message: 'Escalating to deterministic template path',
      objectiveSuffix: isBroadUiRebuildIntent(objective)
        ? '\n\nBroad UI rebuild: use fullContent rewrites on entry files (App.tsx, index.css).'
        : '',
      preferDeterministicTemplate: false,
    }
  }

  return {
    next: 'surgical',
    message: 'Starting with surgical edits',
    objectiveSuffix: '',
    preferDeterministicTemplate: false,
  }
}

export function strategyLabel(level: RunEditStrategyLevel): string {
  switch (level) {
    case 'surgical':
      return 'Surgical'
    case 'full_regeneration':
      return 'Full regeneration'
    case 'deterministic_template':
      return 'Built-in template'
    case 'escalate':
      return 'Escalated to user'
  }
}
