import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'

/** Injected blocks must not affect enhancement / broad-UI routing. */
const ROUTING_INTENT_MARKERS = [
  '\n\n## AGENT RUN CONTEXT',
  '\n\nGENERIC APP BUILDER MODE',
  '\n\nPOST-SCAFFOLD',
  '\n\nDYNAMIC PRODUCT BLUEPRINT',
  '\n\nREQUIRED PRODUCT BLUEPRINT',
  '\n\nRUN MEMORY',
  '\n\nUser follow-up:',
] as const

/** User-authored prompt only (strips run-injected planning/context). */
export function userIntentObjectiveForRouting(objective: string): string {
  let t = objective.trim()
  for (const marker of ROUTING_INTENT_MARKERS) {
    const idx = t.indexOf(marker)
    if (idx >= 0) t = t.slice(0, idx).trim()
  }
  return t
}

export interface GreenfieldRunLock {
  runStartedAsGreenfield: boolean
}

export function createGreenfieldRunLock(baseObjective: string): GreenfieldRunLock {
  const userObjective = userIntentObjectiveForRouting(baseObjective)
  return {
    runStartedAsGreenfield: isGreenfieldCreatePrompt(userObjective),
  }
}

export function formatGreenfieldContextPreservedLog(): string {
  return (
    'greenfield_context_preserved=true runStartedAsGreenfield=true ' +
    'enhancement_recompute_blocked=true broadUiDirectGeneration=true'
  )
}

export function formatBundleGenerationEnabledLog(plannedFilesCount?: number): string {
  return `bundleGeneration=true routing=one_shot_bundle${
    plannedFilesCount != null ? ` plannedFilesCount=${plannedFilesCount}` : ''
  }`
}
