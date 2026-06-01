import {
  createFreshDomainRunContext,
  detectAppIntent,
  type AppIntent,
} from '@/lib/agent/app-intent'
import type { TaskVerifierProfileId } from '@/lib/agent/task-verification/types'

/** Locked primary task type for verifier + implementation validation routing. */
export type LockedTaskType = 'calculator' | 'notes' | 'counter'

export interface TaskTypeScores {
  calculator: number
  notes: number
  counter: number
}

export function scoreTaskTypeSignals(objective: string): TaskTypeScores {
  const intent = detectAppIntent(objective)
  return {
    calculator: intent === 'calculator' ? 10 : 0,
    notes: intent === 'notes' ? 10 : 0,
    counter: intent === 'counter' ? 10 : 0,
  }
}

/** Resolve locked task type from current prompt only. */
export function resolveLockedTaskType(objective: string | undefined): LockedTaskType | null {
  const intent = detectAppIntent(objective ?? '')
  if (intent === 'calculator' || intent === 'counter' || intent === 'notes') {
    return intent
  }
  return null
}

/** Outcome verifier profile for this objective (current prompt only). */
export function resolveSelectedVerifier(objective: string): TaskVerifierProfileId {
  return createFreshDomainRunContext(objective).profileId
}

export function selectedVerifierLogLine(profileId: TaskVerifierProfileId): string {
  return `selectedVerifier=${profileId}`
}

export function appIntentFromObjective(objective: string): AppIntent {
  return detectAppIntent(objective)
}

/** Notes-app implementation checks must never run when calculator is locked. */
export function isNotesImplementationValidationAllowed(objective: string | undefined): boolean {
  return detectAppIntent(objective ?? '') === 'notes'
}
