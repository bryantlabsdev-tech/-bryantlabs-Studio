import { describe, expect, it } from 'vitest'
import {
  CLOUD_BACKOFF_MAX_SEC,
  computeCloudBackoffSeconds,
} from '@/lib/ai/cloud-rate-limit-backoff'

describe('cloud-rate-limit-backoff', () => {
  it('follows 30s → 60s → 120s → 5min schedule', () => {
    expect(computeCloudBackoffSeconds(0)).toBe(30)
    expect(computeCloudBackoffSeconds(1)).toBe(60)
    expect(computeCloudBackoffSeconds(2)).toBe(120)
    expect(computeCloudBackoffSeconds(3)).toBe(300)
    expect(computeCloudBackoffSeconds(10)).toBe(CLOUD_BACKOFF_MAX_SEC)
  })

  it('never exceeds 5 minutes', () => {
    expect(computeCloudBackoffSeconds(2, 600)).toBe(300)
  })
})
