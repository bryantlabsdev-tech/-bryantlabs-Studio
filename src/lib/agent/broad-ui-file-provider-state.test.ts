import { describe, expect, it } from 'vitest'
import { createBroadUiFileProviderState } from '@/lib/agent/broad-ui-file-provider-state'

describe('BroadUiFileProviderState', () => {
  it('disables cloud provider after timeout and blocks retry', () => {
    const state = createBroadUiFileProviderState()
    const path = 'src/components/CounterControls.tsx'

    expect(state.shouldSkipCloudAttempt(path, 'gemini')).toBe(false)
    state.markProviderTimedOut(path, 'gemini')
    expect(state.isProviderDisabledForFile(path, 'gemini')).toBe(true)
    expect(state.shouldSkipCloudAttempt(path, 'gemini')).toBe(true)
  })

  it('blocks cloud while local fallback is active', () => {
    const state = createBroadUiFileProviderState()
    const path = 'src/App.tsx'

    state.beginLocalFallback(path)
    expect(state.isLocalFallbackActive(path)).toBe(true)
    expect(state.shouldSkipCloudAttempt(path, 'gemini')).toBe(true)
  })

  it('aborts in-flight cloud when local fallback begins', () => {
    const state = createBroadUiFileProviderState()
    const path = 'src/App.tsx'
    const signal = state.beginCloudAttempt(path)
    expect(signal.aborted).toBe(false)
    state.beginLocalFallback(path)
    expect(signal.aborted).toBe(true)
  })
})
