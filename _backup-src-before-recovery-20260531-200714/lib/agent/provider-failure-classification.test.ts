import { describe, expect, it } from 'vitest'
import { LocalDirectGenTimeoutError } from '@/lib/agent/local-direct-gen-timeout'
import { OLLAMA_OFFLINE_MESSAGE } from '@/lib/ollama'
import * as providerClassification from '@/lib/agent/provider-failure-classification'
import {
  classifyBroadUiProviderFailure,
  isBlaiInternalRuntimeError,
  isOllamaUnreachableMessage,
  INTERNAL_AGENT_SOURCE_ERROR_CODE,
  OLLAMA_NOT_RUNNING_CODE,
  OLLAMA_NOT_RUNNING_FIX,
  OLLAMA_UNSTABLE_CODE,
  OLLAMA_UNSTABLE_FIX,
} from '@/lib/agent/provider-failure-classification'
import { LOCAL_GENERATION_TIMEOUT_CODE } from '@/lib/agent/local-direct-gen-timeout'
import { suggestedFixForGenerationReason } from '@/lib/agent/generation-failure'

describe('provider-failure-classification', () => {
  it('maps Ollama is not running to ollama_not_running', () => {
    expect(isOllamaUnreachableMessage(OLLAMA_OFFLINE_MESSAGE)).toBe(true)
    const r = classifyBroadUiProviderFailure(
      new Error(OLLAMA_OFFLINE_MESSAGE),
      false
    )
    expect(r.reason).toBe(OLLAMA_NOT_RUNNING_CODE)
    expect(r.provider).toBe('ollama')
  })

  it('maps ECONNREFUSED to ollama_not_running for local', () => {
    const r = classifyBroadUiProviderFailure(
      new Error('fetch failed ECONNREFUSED 127.0.0.1:11434'),
      false
    )
    expect(r.reason).toBe(OLLAMA_NOT_RUNNING_CODE)
  })

  it('maps connection refused to ollama_not_running when health never passed', () => {
    expect(
      classifyBroadUiProviderFailure(new Error('connection refused'), false).reason
    ).toBe(OLLAMA_NOT_RUNNING_CODE)
  })

  it('maps connection refused to ollama_unstable when health had passed', () => {
    expect(
      classifyBroadUiProviderFailure(new Error('connection refused'), false, {
        providerHealthPassed: true,
      }).reason
    ).toBe(OLLAMA_UNSTABLE_CODE)
    expect(suggestedFixForGenerationReason(OLLAMA_UNSTABLE_CODE)).toBe(OLLAMA_UNSTABLE_FIX)
    expect(OLLAMA_UNSTABLE_FIX).toContain('reachable during health check')
  })

  it('keeps LocalDirectGenTimeoutError as local_generation_timeout', () => {
    const err = new LocalDirectGenTimeoutError('src/App.tsx', 'ollama', 90_000)
    expect(classifyBroadUiProviderFailure(err, false).reason).toBe(
      LOCAL_GENERATION_TIMEOUT_CODE
    )
  })

  it('does not map Ollama offline message to local_generation_timeout', () => {
    const r = classifyBroadUiProviderFailure(
      new Error('Ollama is not running. Open Terminal and run: ollama serve'),
      false
    )
    expect(r.reason).not.toBe(LOCAL_GENERATION_TIMEOUT_CODE)
    expect(r.reason).toBe(OLLAMA_NOT_RUNNING_CODE)
  })

  it('suggested fix includes ollama serve', () => {
    expect(suggestedFixForGenerationReason(OLLAMA_NOT_RUNNING_CODE)).toBe(
      OLLAMA_NOT_RUNNING_FIX
    )
    expect(suggestedFixForGenerationReason(OLLAMA_NOT_RUNNING_CODE)).toMatch(
      /ollama serve/i
    )
  })

  it('maps ReferenceError to internal_agent_source_error not local_generation_timeout', () => {
    const err = new ReferenceError('ensureOllamaForLocalBundle is not defined')
    expect(isBlaiInternalRuntimeError(err)).toBe(true)
    const r = classifyBroadUiProviderFailure(err, false)
    expect(r.reason).toBe(INTERNAL_AGENT_SOURCE_ERROR_CODE)
    expect(r.reason).not.toBe(LOCAL_GENERATION_TIMEOUT_CODE)
  })

  it('ensureOllamaForLocalBundle returns ollama_not_running when health check fails', async () => {
    const result = await providerClassification.runEnsureOllamaForLocalBundle(
      async () => ({ ok: false, reason: OLLAMA_NOT_RUNNING_CODE })
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe(OLLAMA_NOT_RUNNING_CODE)
    }
  })

  it('ensureOllamaForLocalBundle maps missing helper to internal_agent_source_error', async () => {
    const result = await providerClassification.runEnsureOllamaForLocalBundle(async () => {
      throw new ReferenceError('ensureOllamaForLocalBundle is not defined')
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe(INTERNAL_AGENT_SOURCE_ERROR_CODE)
      expect(result.detail).toMatch(/not defined/i)
    }
  })

})
