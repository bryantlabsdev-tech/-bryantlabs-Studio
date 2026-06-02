import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'

// Routing-text helpers live in a dependency-free leaf module to avoid a circular
// import between greenfield-detection and greenfield-run-state. Re-exported here
// for backward compatibility with existing import sites.
export {
  userIntentObjectiveForRouting,
  extractUserFollowUp,
  routingIntentObjective,
} from '@/lib/agent/routing-objective'

export interface GreenfieldRunLock {
  runStartedAsGreenfield: boolean
}

export function createGreenfieldRunLock(baseObjective: string): GreenfieldRunLock {
  // Pass the full objective; isGreenfieldCreatePrompt is follow-up aware.
  return {
    runStartedAsGreenfield: isGreenfieldCreatePrompt(baseObjective),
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
