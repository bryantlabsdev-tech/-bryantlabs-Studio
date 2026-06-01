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

export function advanceRunEditStrategy(
  current: RunEditStrategyLevel,
  objective: string
): RunStrategyAdvanceResult {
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
