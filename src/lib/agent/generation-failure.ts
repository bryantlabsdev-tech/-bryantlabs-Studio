import { LOCAL_GENERATION_TIMEOUT_CODE } from '@/lib/agent/local-direct-gen-timeout'
import { CLOUD_GENERATION_TIMEOUT_CODE } from '@/lib/agent/cloud-direct-gen-timeout'
import {
  INTERNAL_AGENT_SOURCE_ERROR_CODE,
  OLLAMA_NOT_RUNNING_CODE,
  OLLAMA_NOT_RUNNING_FIX,
  OLLAMA_UNSTABLE_CODE,
  OLLAMA_UNSTABLE_FIX,
  OLLAMA_UNSTABLE_SINGLE_FILE_CODE,
  OLLAMA_UNSTABLE_SINGLE_FILE_FIX,
} from '@/lib/agent/provider-failure-classification'

export interface ProviderAttemptFailure {
  provider: string
  reason: string
}

export interface GenerationFailureDetail {
  plannedPaths: string[]
  appliedPaths: string[]
  failed: Array<{ path: string; reason: string; provider?: string }>
  providersTried: string[]
  lastProviderUsed: string
  providerAttemptFailures?: ProviderAttemptFailure[]
  objective?: string
}

export function suggestedFixForGenerationReason(reason: string): string {
  if (
    reason === INTERNAL_AGENT_SOURCE_ERROR_CODE ||
    reason.includes(INTERNAL_AGENT_SOURCE_ERROR_CODE)
  ) {
    return 'Internal BLAI error during provider preflight. Restart npm run electron:dev after pulling the latest code.'
  }
  if (
    reason === OLLAMA_UNSTABLE_SINGLE_FILE_CODE ||
    reason.includes(OLLAMA_UNSTABLE_SINGLE_FILE_CODE)
  ) {
    return OLLAMA_UNSTABLE_SINGLE_FILE_FIX
  }
  if (reason === OLLAMA_UNSTABLE_CODE || reason.includes(OLLAMA_UNSTABLE_CODE)) {
    return OLLAMA_UNSTABLE_FIX
  }
  if (
    reason === OLLAMA_NOT_RUNNING_CODE ||
    reason.includes(OLLAMA_NOT_RUNNING_CODE)
  ) {
    return OLLAMA_NOT_RUNNING_FIX
  }
  if (reason.includes(LOCAL_GENERATION_TIMEOUT_CODE) || reason.includes('local_timeout')) {
    return 'Local model timed out. Ensure Ollama is running, try a faster model, enable a cloud provider, or reduce the planned file count.'
  }
  if (reason.includes(CLOUD_GENERATION_TIMEOUT_CODE) || reason.includes('cloud_timeout')) {
    return 'Cloud model timed out. Retry, switch provider, or use force-local with a capable local model.'
  }
  if (reason.includes('json_truncated')) {
    return 'Local model output was cut off before JSON finished. BLAI retries single files as raw source when possible; retry or reduce file count.'
  }
  if (reason.includes('ollama_raw_mode_returned_bundle')) {
    return 'Local model returned a multi-file JSON bundle instead of raw source. BLAI retried with a stricter raw-only prompt; retry or switch provider.'
  }
  if (reason.includes('single_file_parse_failed')) {
    return 'Raw single-file output failed validation (syntax or empty). Retry generation for that path.'
  }
  if (reason.includes('missing_from_bundle_response')) {
    return 'The model JSON bundle omitted this planned path. BLAI may retry it as a raw single file when batch parsing fails.'
  }
  if (reason.includes('file_write_failed')) {
    return 'Generated file passed validation but could not be written to disk. Check folder permissions and disk path, then retry.'
  }
  if (reason.includes('planner_file_count_validation_failed')) {
    return 'The planner proposed too many files for this task. Retry with a simpler prompt or fewer features; BLAI will minimize the file plan automatically.'
  }
  if (reason.includes('bundle_parse')) {
    return 'Model did not return valid multi-file JSON. Retry the run or simplify the app request (fewer features).'
  }
  if (reason.includes('validation')) {
    return 'Generated file failed validation. Retry; the model must return complete, valid source for each planned path.'
  }
  if (reason.includes('empty_response')) {
    return 'Model returned empty content. Check provider connectivity and retry.'
  }
  return 'Retry generation. BLAI only applies model-produced files — no built-in app templates are used.'
}

export function formatGreenfieldGenerationFailure(detail: GenerationFailureDetail): string {
  const lines = [
    'Generation failed — no template fallback was applied.',
    `Planned: ${detail.plannedPaths.join(', ') || '(none)'}`,
    `Applied: ${detail.appliedPaths.join(', ') || '(none)'}`,
    `Providers tried: ${detail.providersTried.join(', ') || 'none'}`,
    `Last provider: ${detail.lastProviderUsed}`,
  ]
  for (const attempt of detail.providerAttemptFailures ?? []) {
    lines.push(`Provider failed: ${attempt.provider} | reason=${attempt.reason}`)
  }
  for (const f of detail.failed) {
    const fix = suggestedFixForGenerationReason(f.reason)
    lines.push(
      `Failed file: ${f.path} | provider=${f.provider ?? detail.lastProviderUsed} | reason=${f.reason} | fix: ${fix}`
    )
  }
  if (detail.failed.length === 0 && detail.plannedPaths.length) {
    const missing = detail.plannedPaths.filter((p) => !detail.appliedPaths.includes(p))
    for (const path of missing) {
      lines.push(
        `Failed file: ${path} | provider=${detail.lastProviderUsed} | reason=not_applied | fix: ${suggestedFixForGenerationReason('not_applied')}`
      )
    }
  }
  return lines.join('\n')
}

export function formatGreenfieldGenerationFailureLog(detail: GenerationFailureDetail): string {
  const summary = detail.failed
    .map((f) => `${f.path}:${f.reason}`)
    .join(';')
  return `[generation-failure] providers=${detail.providersTried.join(',')} failed=${summary || 'none'}`
}
