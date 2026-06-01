import { describe, expect, it } from 'vitest'
import {
  captureShadowBaseline,
  clearShadowBaseline,
  diffPreviewDomSnapshots,
  getShadowBaseline,
  shadowVerifyKey,
} from '@/lib/agent/shadow-verify'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

const baseSnapshot = (): PreviewDomSnapshot => ({
  ok: true,
  buttons: [{ text: '1' }, { text: '2' }],
  inputs: [{ placeholder: 'Enter first number' }],
  visibleText: ['Calculator'],
  classCounts: { 'calc-old': 1 },
})

describe('shadow-verify', () => {
  it('diffs button and class changes', () => {
    const before = baseSnapshot()
    const after: PreviewDomSnapshot = {
      ok: true,
      buttons: Array.from({ length: 12 }, (_, i) => ({ text: String(i % 10) })),
      inputs: [],
      visibleText: ['Calculator Pro'],
      classCounts: { 'calc-grid': 1, 'calc-display': 1 },
    }
    const diff = diffPreviewDomSnapshots(before, after)
    expect(diff.ok).toBe(true)
    expect(diff.layoutChanged).toBe(true)
    expect(diff.buttonDelta).toBe(10)
    expect(diff.inputDelta).toBe(-1)
    expect(diff.newClasses).toContain('calc-grid')
    expect(diff.removedClasses).toContain('calc-old')
  })

  it('stores and clears baseline by key', () => {
    const key = shadowVerifyKey('proj', 'run-1')
    const snap = baseSnapshot()
    captureShadowBaseline(key, snap)
    expect(getShadowBaseline(key)?.buttons?.length).toBe(2)
    clearShadowBaseline(key)
    expect(getShadowBaseline(key)).toBeNull()
  })
})
