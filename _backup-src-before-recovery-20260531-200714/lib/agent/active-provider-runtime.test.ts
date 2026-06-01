import { describe, expect, it, beforeEach } from 'vitest'
import { formatActiveProviderLog } from '@/lib/agent/active-provider-runtime'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { activeProviderStatusBadgeLabel } from '@/lib/ai/provider-override'

describe('active-provider-runtime', () => {
  beforeEach(() => {
    useAgentRunStore.setState({
      activeRun: {
        id: 'run-1',
        taskId: 't1',
        projectId: 'p1',
        sessionId: 's1',
        status: 'editing',
        objective: 'test',
        steps: [],
        patches: [],
        streamLog: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      providerDiagnostics: {
        provider: 'anthropic',
        model: 'claude',
        retryAt: Date.now() + 60_000,
        retryAfterSeconds: 60,
        lastErrorKind: 'quota_exceeded',
        lastErrorMessage: 'quota',
        retryCount: 1,
        backoffAttempt: 0,
      },
    })
  })

  it('formats activeProvider log lines', () => {
    expect(formatActiveProviderLog('gemini', 'fallback_from_anthropic')).toBe(
      'activeProvider=gemini reason=fallback_from_anthropic'
    )
  })

  it('badge shows Ollama generating when active provider is ollama', () => {
    expect(
      activeProviderStatusBadgeLabel({
        activeProvider: 'ollama',
        generating: true,
        selectedOverride: 'anthropic_cloud',
      })
    ).toBe('Ollama generating')
  })

  it('badge prefers active provider over Claude override', () => {
    expect(
      activeProviderStatusBadgeLabel({
        activeProvider: 'ollama',
        generating: true,
        selectedOverride: 'anthropic_cloud',
      })
    ).not.toContain('CLAUDE')
  })
})
