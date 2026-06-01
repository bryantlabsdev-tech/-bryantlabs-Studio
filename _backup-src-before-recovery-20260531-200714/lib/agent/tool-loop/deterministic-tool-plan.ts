import type { AppSettings } from '@/types'
import type { ToolLoopTurn } from '@/types/tool-loop'

export type DeterministicTemplateId =
  | 'calculator'
  | 'counter'
  | 'generic'

export interface DeterministicToolPlan {
  templateId: DeterministicTemplateId
  summary: string
  steps: ToolLoopTurn[]
}

export function resolveDeterministicTemplateId(
  objective: string | undefined
): DeterministicTemplateId | null {
  if (!isBroadUiRebuildIntent(objective)) return null
  const detected = detectDomainPack(objective ?? '')
  if (!detected || detected.confidence < 0.9) return null
  if (detected.pack.id === 'calculator') return 'calculator'
  if (detected.pack.id === 'counter') return 'counter'
  return null
}

/** Pre-built tool steps — disabled; BLAI uses model-generated files only. */
export function resolveDeterministicToolPlan(
  _objective: string | undefined,
  _settings?: AppSettings | null
): DeterministicToolPlan | null {
  return null
}
