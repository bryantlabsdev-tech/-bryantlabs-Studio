import type { AppSettings } from '@/types'
import { runFullRegenerationPipeline } from '@/lib/agent/full-regeneration/pipeline'
import { verifyImplementationCompleteness } from '@/lib/agent/implementation-verify'
import type {
  FullRegenerationPipelineResult,
  RunFullRegenerationPipelineOpts,
} from '@/lib/agent/full-regeneration/types'
import { userExplicitlyRequestedScaffold } from '@/lib/agent/scaffold-guard'

export interface RegenerationRecoveryResult extends FullRegenerationPipelineResult {
  recoverySteps: string[]
}

function pipelinePassesImplementationCheck(
  result: FullRegenerationPipelineResult,
  opts: RunFullRegenerationPipelineOpts
): boolean {
  if (!result.ok || !result.fullContent) return false
  const check = verifyImplementationCompleteness({
    content: result.fullContent,
    before: opts.before,
    objective: opts.objective,
    path: opts.path,
    allowScaffold: opts.allowGenericScaffold,
  })
  return check.ok
}

/**
 * Run full regeneration with retries: base → cloud boost → narrowed scope.
 * Never enables generic scaffold unless explicitly requested.
 */
export async function runFullRegenerationWithRecovery(
  opts: RunFullRegenerationPipelineOpts & { settings: AppSettings }
): Promise<RegenerationRecoveryResult> {
  const recoverySteps: string[] = []
  const allowScaffold =
    opts.allowGenericScaffold ?? userExplicitlyRequestedScaffold(opts.objective)

  const baseOpts: RunFullRegenerationPipelineOpts = {
    ...opts,
    allowGenericScaffold: allowScaffold,
  }

  let result = await runFullRegenerationPipeline(baseOpts)
  let lastResult = result
  if (pipelinePassesImplementationCheck(result, baseOpts)) {
    return { ...result, recoverySteps }
  }
  if (result.ok && result.fullContent) {
    recoverySteps.push('implementation_verify_failed')
    result = {
      ...result,
      ok: false,
      fullContent: null,
      failureMessage: verifyImplementationCompleteness({
        content: result.fullContent,
        before: opts.before,
        objective: opts.objective,
        path: opts.path,
      }).failureMessage,
    }
    lastResult = result
  }

  if (!opts.rawModelOutput && opts.settings && !allowScaffold) {
    const cloudRetries: Array<{ label: string; preferredCloud: 'groq' | 'gemini' }> = [
      { label: 'cloud_retry_groq', preferredCloud: 'groq' },
      { label: 'cloud_retry_gemini', preferredCloud: 'gemini' },
    ]
    for (const retry of cloudRetries) {
      recoverySteps.push(retry.label)
      const retried = await runFullRegenerationPipeline({
        ...baseOpts,
        regenerationHint: `Return a complete working implementation with real React state and event handlers. Placeholder/scaffold/TODO-only UI is forbidden. Task: ${opts.objective}`,
        preferredCloud: retry.preferredCloud,
      })
      lastResult = retried
      if (pipelinePassesImplementationCheck(retried, baseOpts)) {
        recoverySteps.push(`${retry.label}_ok`)
        return { ...retried, recoverySteps }
      }
    }
  }

  if (!opts.rawModelOutput && opts.settings && !allowScaffold) {
    recoverySteps.push('scoped_retry')
    const scopedObjective = `Implement only the core interactive behavior (no placeholders): ${opts.objective}`
    const scoped = await runFullRegenerationPipeline({
      ...baseOpts,
      objective: scopedObjective,
      regenerationHint:
        'Smaller scope: implement minimal working UI with useState and wired handlers only.',
    })
    lastResult = scoped
    if (pipelinePassesImplementationCheck(scoped, { ...baseOpts, objective: scopedObjective })) {
      recoverySteps.push('scoped_retry_ok')
      return { ...scoped, recoverySteps }
    }
  }

  recoverySteps.push('recovery_exhausted')
  return { ...lastResult, recoverySteps }
}
