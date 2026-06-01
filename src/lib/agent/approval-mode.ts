import type { RunApprovalMode } from '@/types/agent-run'

export type AgentApprovalMode = 'safe_auto' | 'review_first' | 'full_auto'

const STORAGE_KEY = 'blai-agent-approval-mode'

export const APPROVAL_MODE_LABELS: Record<
  AgentApprovalMode,
  { title: string; description: string }
> = {
  safe_auto: {
    title: 'Safe Auto',
    description: 'Applies low-risk edits and runs npm install/dev/build/tsc automatically.',
  },
  review_first: {
    title: 'Review First',
    description: 'Shows the diff before applying. You approve, then verification runs.',
  },
  full_auto: {
    title: 'Full Auto',
    description: 'For local test projects — auto-apply and auto-run safe commands.',
  },
}

export function getAgentApprovalMode(): AgentApprovalMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'review_first' || v === 'full_auto' || v === 'safe_auto') return v
  } catch {
    /* ignore */
  }
  return 'safe_auto'
}

export function setAgentApprovalMode(mode: AgentApprovalMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    /* ignore */
  }
}

/** Map UI mode → run engine mode (supports legacy values). */
export function toRunApprovalMode(mode: AgentApprovalMode | RunApprovalMode): RunApprovalMode {
  if (mode === 'safe_auto' || mode === 'auto_safe') return 'auto_safe'
  if (mode === 'review_first' || mode === 'step_by_step' || mode === 'full_plan') {
    return 'review_first'
  }
  if (mode === 'full_auto') return 'full_auto'
  return 'auto_safe'
}

export function shouldAutoApplyPatches(
  mode: RunApprovalMode,
  avgConfidence: number,
  patchCount: number
): boolean {
  if (patchCount === 0) return false
  if (mode === 'review_first' || mode === 'step_by_step' || mode === 'full_plan') {
    return false
  }
  if (mode === 'full_auto') return true
  return avgConfidence >= 52
}

/** Low confidence → pause for user unless full auto. */
export function shouldPauseForLowConfidence(
  mode: RunApprovalMode,
  avgConfidence: number,
  minScore: number
): boolean {
  if (mode === 'full_auto') return false
  if (mode === 'review_first' || mode === 'step_by_step' || mode === 'full_plan') {
    return avgConfidence < 40
  }
  return avgConfidence < 48 || minScore < 42
}

/** Map persisted run mode → composer UI mode. */
export function runApprovalModeToUi(mode: RunApprovalMode): AgentApprovalMode {
  if (mode === 'full_auto') return 'full_auto'
  if (mode === 'review_first' || mode === 'step_by_step' || mode === 'full_plan') {
    return 'review_first'
  }
  return 'safe_auto'
}

export function shouldAutoRunCommand(mode: RunApprovalMode, tier: 'allowed' | 'needs_confirm' | 'blocked'): boolean {
  if (tier === 'blocked') return false
  if (mode === 'full_auto') return tier === 'allowed' || tier === 'needs_confirm'
  if (mode === 'auto_safe') return tier === 'allowed'
  return false
}
