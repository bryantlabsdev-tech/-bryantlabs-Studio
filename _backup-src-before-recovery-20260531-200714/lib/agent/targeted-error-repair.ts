import type { StructuredDiagnostic } from '@/types/agent-run'
import {
  buildTargetedRepairObjectiveFromDiagnostics,
  buildTypeScriptRepairPromptBlock,
  classifyTsRepairDiagnostic,
  normalizeTsErrorSignature,
  type RepairStrategyLevel,
} from '@/lib/agent/diagnostics/typescript-repair-strategy'

export {
  normalizeTsErrorSignature,
  buildTypeScriptRepairPromptBlock as buildTsErrorHintsBlock,
}

/** Classify from a raw error message (tests + legacy callers). */
export function classifyTypeScriptError(message: string) {
  return classifyTsRepairDiagnostic({
    id: 'msg',
    severity: 'error',
    message,
    source: 'build',
    raw: message,
  })
}

export type { ClassifiedTsRepair as ClassifiedTsError } from '@/lib/agent/diagnostics/typescript-repair-strategy'

export function classifyTypeScriptDiagnostics(diags: StructuredDiagnostic[]) {
  return diags
    .filter((d) => d.severity === 'error')
    .slice(0, 6)
    .map(classifyTsRepairDiagnostic)
}

export function buildTargetedRepairPromptBlock(
  diags: StructuredDiagnostic[],
  strategy: RepairStrategyLevel = 'targeted_patch'
): string {
  return buildTypeScriptRepairPromptBlock(diags, {
    strategy,
    avoidFullRegen: true,
  })
}

export function buildTargetedRepairObjective(
  baseObjective: string,
  diags: StructuredDiagnostic[],
  strategy: RepairStrategyLevel = 'targeted_patch'
): string {
  return buildTargetedRepairObjectiveFromDiagnostics(baseObjective, diags, strategy)
}

export function buildRepeatedErrorBlockerMessage(
  diags: StructuredDiagnostic[]
): string {
  const classified = diags
    .filter((d) => d.severity === 'error')
    .slice(0, 4)
    .map(classifyTsRepairDiagnostic)
  const primary = classified[0]
  const loc = primary?.file
    ? `${primary.file}${primary.line ? `:${primary.line}` : ''}`
    : 'unknown location'
  return [
    'The same TypeScript error appeared twice — stopping repair to avoid a loop.',
    `Blocker: ${loc} — ${primary?.message.slice(0, 160) ?? 'see diagnostics'}`,
    primary?.hint ? `Suggested fix: ${primary.hint}` : '',
    'Edit that line manually or send a follow-up with the exact change you want.',
  ]
    .filter(Boolean)
    .join('\n')
}

export type RepairProgressPhase =
  | 'error_found'
  | 'file_changed'
  | 'fix_applied'
  | 'build_result'

export function formatRepairProgressLabel(
  phase: RepairProgressPhase,
  detail: string
): string {
  switch (phase) {
    case 'error_found':
      return `Error found: ${detail}`
    case 'file_changed':
      return `File to change: ${detail}`
    case 'fix_applied':
      return `Fix applied: ${detail}`
    case 'build_result':
      return `Build result: ${detail}`
  }
}

/** After a repair pass, verify with a single typecheck (not full npm build). */
export function buildTargetedRepairVerifyCommands(
  patches: { path: string }[]
): string[] {
  const hasTs = patches.some((p) => /\.(ts|tsx)$/.test(p.path))
  return hasTs ? ['npx tsc --noEmit'] : []
}
