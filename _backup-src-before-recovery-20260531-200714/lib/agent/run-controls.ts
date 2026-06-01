import type { AgentRun } from '@/types/agent-run'
import type { ProviderDiagnosticsState } from '@/lib/ai/provider-diagnostics'
import {
  buildProviderRecoveryView,
  isSoftProviderThrottle,
  providerDiagnosticsMatchResolvedProvider,
} from '@/lib/ai/provider-error-ux'

export type CanonicalRunState =
  | 'idle'
  | 'running'
  | 'paused'
  | 'waiting_for_user'
  | 'waiting_for_approval'
  | 'rate_limited'
  | 'failed'
  | 'completed'
  | 'cancelled'

export interface RunControlState {
  canonicalState: CanonicalRunState
  showRun: boolean
  showPause: boolean
  showContinue: boolean
  showStop: boolean
  showRetry: boolean
  showApprove: boolean
  disableRun: boolean
  disablePause: boolean
  disableContinue: boolean
  disableStop: boolean
  continueLabel: string
  pauseLabel: string
  stopLabel: string
  runLabel: string
  statusMessage?: string
}

function isRateLimitStep(stepId: string | undefined): boolean {
  return (
    stepId === 'cloud_rate_limit' ||
    stepId === 'gemini_rate_limit' ||
    stepId === 'provider_error'
  )
}

function isPatchApprovalStep(stepId: string | undefined): boolean {
  return stepId === 'apply_patches' || stepId === 'low_confidence'
}

export function getCanonicalRunState(opts: {
  run: AgentRun | null
  paused: boolean
  pendingPatchCount: number
  diagnostics?: ProviderDiagnosticsState | null
}): CanonicalRunState {
  const { run, paused, pendingPatchCount, diagnostics } = opts
  if (!run || run.status === 'idle') return 'idle'
  if (run.status === 'cancelled') return 'cancelled'
  if (
    run.status === 'completed' ||
    run.status === 'completed_partial' ||
    run.status === 'preview_ready'
  ) {
    return 'completed'
  }
  if (run.status === 'failed' || run.status === 'verification_failed') return 'failed'
  if (run.status === 'paused' || paused) return 'paused'

  if (run.status === 'waiting_user') {
    const stepId = run.pendingApproval?.stepId
    if (isPatchApprovalStep(stepId) && pendingPatchCount > 0) return 'waiting_for_approval'
    if (
      isRateLimitStep(stepId) &&
      diagnostics &&
      isSoftProviderThrottle(diagnostics.lastErrorKind)
    ) {
      return 'rate_limited'
    }
    return 'waiting_for_user'
  }

  if (run.status === 'failed_needs_user') return 'waiting_for_user'
  return 'running'
}

export function getRunControlState(opts: {
  run: AgentRun | null
  paused: boolean
  pendingPatchCount: number
  diagnostics?: ProviderDiagnosticsState | null
  nowMs?: number
  hasProviderChange?: boolean
}): RunControlState {
  const {
    run,
    paused,
    pendingPatchCount,
    diagnostics,
    nowMs = Date.now(),
    hasProviderChange = false,
  } = opts
  const canonicalState = getCanonicalRunState({ run, paused, pendingPatchCount, diagnostics })
  const rateLimitReady = !diagnostics || nowMs >= diagnostics.retryAt
  const stepId = run?.pendingApproval?.stepId
  const blockedUntilProviderChange =
    stepId === 'openrouter_model_unavailable' ||
    (stepId === 'provider_error' && diagnostics?.lastErrorKind !== 'rate_limited') ||
    diagnostics?.lastErrorKind === 'model_unavailable' ||
    diagnostics?.lastErrorKind === 'invalid_key'

  const showApprove = canonicalState === 'waiting_for_approval' && pendingPatchCount > 0
  const showPause = canonicalState === 'running'
  const showStop =
    canonicalState === 'running' ||
    canonicalState === 'paused' ||
    canonicalState === 'waiting_for_user' ||
    canonicalState === 'waiting_for_approval' ||
    canonicalState === 'rate_limited'

  const resumableWaitingUser =
    canonicalState === 'waiting_for_user' &&
    !isPatchApprovalStep(stepId) &&
    !showApprove &&
    (!blockedUntilProviderChange || hasProviderChange)
  const resumableRateLimit = canonicalState === 'rate_limited' && rateLimitReady
  const resumablePaused = canonicalState === 'paused'
  const resumableFailedNeedsUser = run?.status === 'failed_needs_user'
  const showContinue =
    resumablePaused || resumableWaitingUser || resumableRateLimit || resumableFailedNeedsUser

  const showRun =
    canonicalState === 'idle' ||
    canonicalState === 'completed' ||
    canonicalState === 'failed' ||
    canonicalState === 'cancelled'

  const showRetry = canonicalState === 'rate_limited' && rateLimitReady

  let statusMessage: string | undefined
  if (run?.status === 'cancelled') statusMessage = 'Run stopped by user.'
  if (canonicalState === 'paused') statusMessage = 'Run paused at safe checkpoint.'
  if (
    canonicalState === 'rate_limited' &&
    diagnostics &&
    providerDiagnosticsMatchResolvedProvider(
      diagnostics,
      run?.resolvedProvider,
      run?.activeProvider
    )
  ) {
    statusMessage = buildProviderRecoveryView(diagnostics).headline
  }

  const runTerminated = run
    ? run.status === 'completed' ||
      run.status === 'completed_partial' ||
      run.status === 'verification_failed' ||
      run.status === 'failed' ||
      run.status === 'cancelled' ||
      run.status === 'idle'
    : true

  return {
    canonicalState,
    showRun,
    showPause,
    showContinue,
    showStop,
    showRetry,
    showApprove,
    disableRun: !showRun,
    disablePause: !showPause,
    disableContinue: !showContinue,
    disableStop: !showStop || runTerminated,
    continueLabel: 'Continue',
    pauseLabel: 'Pause',
    stopLabel: 'Stop',
    runLabel: 'Run Agent',
    statusMessage,
  }
}
