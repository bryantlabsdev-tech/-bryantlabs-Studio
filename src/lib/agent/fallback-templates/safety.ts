import { getElectronAPI } from '@/lib/electron/api'
import { isLocalDesktopRuntime } from '@/lib/platform'
import {
  isBroadUiRebuildIntent,
  isCalculatorTemplateIntent,
} from '@/lib/agent/jsx-task-intent'

export interface DeterministicFallbackGate {
  projectId: string
  objective: string
  /** Model full-rewrite attempts already failed */
  modelRewriteFailed: boolean
}

/** Only apply hardcoded templates when safety gates pass. */
export async function canUseDeterministicFallback(
  gate: DeterministicFallbackGate
): Promise<boolean> {
  if (!gate.modelRewriteFailed) return false
  if (!isBroadUiRebuildIntent(gate.objective)) return false
  if (!isCalculatorTemplateIntent(gate.objective)) return false
  if (!isLocalDesktopRuntime()) return false

  const api = getElectronAPI()
  if (!api?.getRepoPath) return false

  try {
    const { path } = await api.getRepoPath(gate.projectId)
    return Boolean(path?.trim())
  } catch {
    return false
  }
}
