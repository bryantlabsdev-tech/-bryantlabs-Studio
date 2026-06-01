import type { AppIntent } from '@/lib/agent/app-intent'
import type { TaskRequirement, TaskVerificationContext } from '@/lib/agent/task-verification/types'
import type { TaskRequirementCheck } from '@/lib/agent/task-verification/types'
import type { DeterministicToolPlan } from '@/lib/agent/tool-loop/deterministic-tool-plan'

export interface DomainPack {
  id: string
  appIntent: AppIntent
  profileId: string
  outcomeChecklistId: string
  requiredClassNames: readonly string[]
  forbiddenClassNames: readonly string[]
  forbiddenComponentPaths: readonly string[]
  detect(objective: string): { confidence: number; reason: string | null }
  extractRequirements(objective: string): TaskRequirement[]
  verify?(ctx: TaskVerificationContext): TaskRequirementCheck[]
  retryHint?(ctx: { objective: string }): string
  deterministicPlan?(objective: string): DeterministicToolPlan | null
}

export interface DomainDetectionResult {
  pack: DomainPack
  confidence: number
  reason: string | null
}
