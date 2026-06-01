import type { ParsedInternalAgentSourceError } from '@/lib/agent/internal-agent-source-error'
import { formatInternalAgentSourceFailureMessage } from '@/lib/agent/internal-agent-source-error'
import type { InternalSelfRepairResult } from '@/lib/agent/internal-agent-self-repair-types'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'

/**
 * Renderer-safe entry: delegates BLAI source self-repair to Electron main (Node-only).
 */
export async function attemptInternalAgentSelfRepair(
  parsed: ParsedInternalAgentSourceError
): Promise<InternalSelfRepairResult> {
  if (!isElectronDesktop()) {
    const userMessage = formatInternalAgentSourceFailureMessage(
      parsed,
      'Self-repair requires the BryantLabs Agent desktop app.'
    )
    return {
      ok: false,
      patchApplied: false,
      validationPassed: false,
      logs: ['selfRepairPatchApplied=false'],
      userMessage,
    }
  }

  const api = getElectronAPI()
  if (!api?.attemptAgentSelfRepair) {
    const userMessage = formatInternalAgentSourceFailureMessage(
      parsed,
      'Self-repair IPC unavailable — restart npm run electron:dev.'
    )
    return {
      ok: false,
      patchApplied: false,
      validationPassed: false,
      logs: ['selfRepairPatchApplied=false'],
      userMessage,
    }
  }

  return api.attemptAgentSelfRepair(parsed)
}

export type { InternalSelfRepairResult } from '@/lib/agent/internal-agent-self-repair-types'
