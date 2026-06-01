/** Browser-safe types for main-process agent self-repair (no Node imports). */

export interface InternalSelfRepairResult {
  ok: boolean
  patchApplied: boolean
  validationPassed: boolean
  logs: string[]
  userMessage: string
  patchDescription?: string
}
