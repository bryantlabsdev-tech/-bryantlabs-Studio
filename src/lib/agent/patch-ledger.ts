import type { AgentPatch } from '@/types/agent'
import type { AgentRun } from '@/types/agent-run'
import { getPendingReviewPatches, mergeAgentPatches } from '@/lib/agent/patch-review'

export interface PatchLedger {
  /** All patches known for this review surface (merged session + run). */
  all: AgentPatch[]
  /** Not applied or rejected — only these need approve/reject UI. */
  pending: AgentPatch[]
  appliedIds: string[]
  rejectedIds: string[]
}

export interface PatchLedgerInput {
  sessionPatches?: AgentPatch[]
  runPatches?: AgentPatch[]
  appliedIds: string[]
  rejectedIds: string[]
}

/** Single projection for review UI and approval gates. */
export function buildPatchLedger(input: PatchLedgerInput): PatchLedger {
  const all = mergeAgentPatches(input.sessionPatches ?? [], input.runPatches ?? [])
  const pending = getPendingReviewPatches(all, input.rejectedIds, input.appliedIds)
  return {
    all,
    pending,
    appliedIds: input.appliedIds,
    rejectedIds: input.rejectedIds,
  }
}

export function buildPatchLedgerFromRun(
  run: AgentRun | null,
  sessionPatches: AgentPatch[],
  appliedIds: string[],
  rejectedIds: string[]
): PatchLedger {
  return buildPatchLedger({
    sessionPatches,
    runPatches: run?.patches ?? [],
    appliedIds,
    rejectedIds,
  })
}
