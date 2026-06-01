import { describe, expect, it } from 'vitest'
import {
  applyLightweightCloudOptions,
  applyReducedOutputOptions,
  estimateOutputBurstRisk,
} from '@/lib/ai/provider-output-guard'

describe('provider-output-guard', () => {
  it('flags heavy request kinds as high risk', () => {
    expect(estimateOutputBurstRisk({ requestKind: 'full_regeneration' })).toBe('high')
    expect(estimateOutputBurstRisk({ requestKind: 'chat' })).toBe('low')
  })

  it('reduces numPredict for smaller retry', () => {
    const reduced = applyReducedOutputOptions({ numPredict: 4000, requestKind: 'patch' })
    expect(reduced.numPredict).toBeLessThan(4000)
    expect(reduced.isCloudRetry).toBe(true)
  })

  it('enables lightweight cloud mode', () => {
    const light = applyLightweightCloudOptions({ requestKind: 'broad_rebuild' })
    expect(light.lightweightCloud).toBe(true)
    expect(light.broadRebuild).toBe(false)
  })
})
