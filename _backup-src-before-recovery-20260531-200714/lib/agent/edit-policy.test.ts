import { describe, expect, it } from 'vitest'
import {
  buildEditPolicyPromptBlock,
  resolveEditPolicy,
  validationOptsFromPolicy,
} from '@/lib/agent/edit-policy'
import { isBroadRebuildTargetFile } from '@/lib/agent/jsx-task-intent'

describe('resolveEditPolicy', () => {
  it('uses broad_rebuild for calculator upgrade prompts', () => {
    const p = resolveEditPolicy({
      objective: 'Upgrade the calculator into a polished modern real calculator',
    })
    expect(p.kind).toBe('broad_rebuild')
    expect(p.allowFullRewriteOnPath('src/App.tsx')).toBe(true)
    expect(p.allowFullRewriteOnPath('src/utils/foo.ts')).toBe(false)
  })

  it('uses error_fix when fixing a single file', () => {
    const p = resolveEditPolicy({
      objective: 'fix errors',
      isErrorFix: true,
      errorFixTargetFile: 'src/App.tsx',
    })
    expect(p.kind).toBe('error_fix')
    expect(p.allowFullRewriteOnPath('src/App.tsx')).toBe(false)
  })

  it('uses iterative_enhancement when user says enhance existing without rebuild', () => {
    const p = resolveEditPolicy({
      objective:
        'Enhance the existing calculator. Do NOT rebuild from scratch. Keep class names.',
    })
    expect(p.kind).toBe('iterative_enhancement')
    expect(p.allowFullRewriteOnPath('src/App.tsx')).toBe(false)
  })

  it('uses surgical for narrow edits', () => {
    const p = resolveEditPolicy({
      objective: 'Fix typo in button label',
    })
    expect(p.kind).toBe('surgical')
    expect(p.requireReadBeforeEdit).toBe(true)
  })

  it('validation opts allow large diff on broad target files', () => {
    const objective = 'Rebuild the UI into a real calculator app'
    const p = resolveEditPolicy({ objective })
    const opts = validationOptsFromPolicy('src/App.tsx', p, objective, {
      beforeContent: 'old',
    })
    expect(opts.allowFullRewrite).toBe(true)
    expect(opts.allowLargeDiff).toBe(true)
    expect(isBroadRebuildTargetFile('src/App.tsx')).toBe(true)
  })

  it('includes policy block in prompts', () => {
    const block = buildEditPolicyPromptBlock(
      resolveEditPolicy({ objective: 'turn this into a real calculator' })
    )
    expect(block).toMatch(/BROAD UI REBUILD/i)
  })
})
