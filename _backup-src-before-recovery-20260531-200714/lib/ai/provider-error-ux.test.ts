import { describe, expect, it } from 'vitest'
import {
  buildProviderRecoveryView,
  friendlyProviderName,
  providerDiagnosticsMatchResolvedProvider,
} from '@/lib/ai/provider-error-ux'

describe('provider-error-ux', () => {
  it('uses friendly Claude label', () => {
    expect(friendlyProviderName('anthropic')).toBe('Claude')
  })

  it('builds calm rate-limit copy', () => {
    const view = buildProviderRecoveryView({
      provider: 'anthropic',
      lastErrorKind: 'rate_limited',
      lastErrorMessage: '429',
      retryAfterSeconds: 30,
    })
    expect(view.headline).toContain('Claude')
    expect(view.headline).toContain('rate limit')
    expect(view.guidance.some((g) => g.includes('not a build failure'))).toBe(true)
  })

  it('does not match anthropic diagnostics while run resolved to ollama', () => {
    expect(
      providerDiagnosticsMatchResolvedProvider(
        { provider: 'anthropic', lastErrorKind: 'quota_exceeded', lastErrorMessage: '', retryAfterSeconds: 0 },
        'ollama'
      )
    ).toBe(false)
  })

  it('matches anthropic diagnostics when run resolved to anthropic', () => {
    expect(
      providerDiagnosticsMatchResolvedProvider(
        { provider: 'anthropic', lastErrorKind: 'quota_exceeded', lastErrorMessage: '', retryAfterSeconds: 0 },
        'anthropic',
        'anthropic'
      )
    ).toBe(true)
  })
})
