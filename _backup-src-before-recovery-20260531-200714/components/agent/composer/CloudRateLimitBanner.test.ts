import { describe, expect, it } from 'vitest'
import { shouldShowCloudRateLimitBanner } from '@/components/agent/composer/CloudRateLimitBanner'

describe('shouldShowCloudRateLimitBanner', () => {
  it('shows banner only for throttle/provider-gate steps with diagnostics', () => {
    expect(
      shouldShowCloudRateLimitBanner({
        hasDiagnostics: true,
        pendingStep: 'cloud_rate_limit',
      })
    ).toBe(true)

    expect(
      shouldShowCloudRateLimitBanner({
        hasDiagnostics: true,
        pendingStep: 'provider_error',
      })
    ).toBe(true)

    expect(
      shouldShowCloudRateLimitBanner({
        hasDiagnostics: false,
        pendingStep: 'cloud_rate_limit',
      })
    ).toBe(false)

    expect(
      shouldShowCloudRateLimitBanner({
        hasDiagnostics: true,
        pendingStep: 'apply_patches',
      })
    ).toBe(false)
  })
})
