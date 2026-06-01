import { describe, expect, it } from 'vitest'
import {
  buildTargetedTsValidationFailureMessage,
  buildTargetedTsRepairRetryPrompt,
} from '@/lib/agent/targeted-surgical-edit'

describe('targeted-surgical-edit validation failures', () => {
  it('TS7006 failure message includes diagnostics, not only generic retry header', () => {
    const msg = buildTargetedTsValidationFailureMessage({
      path: 'src/App.tsx',
      beforeContent: `const inputDigit = (value) => {\n  setDisplay(value)\n}`,
      find: '(value) =>',
      replace: '(value: string) =>',
      objective:
        '- src/App.tsx:7 [TS7006] Parameter \'value\' implicitly has an \'any\' type.',
      details: [
        {
          code: 'tsx_parse_error',
          message: 'Unexpected token',
          line: 7,
        },
      ],
      tscAfterPatch: [
        "src/App.tsx(15,27): error TS7006: Parameter 'operator' implicitly has an 'any' type.",
      ],
    })
    expect(msg).toContain('TARGETED TYPESCRIPT REPAIR FAILED')
    expect(msg).toContain('findMatched: true')
    expect(msg).toContain('replacementParsed: true')
    expect(msg).toContain('[tsx_parse_error]')
    expect(msg).toContain('tscAfterPatch:')
    expect(msg).toContain('errorLineBefore:')
    expect(msg).toContain('Add explicit parameter types')
    expect(msg).not.toBe(buildTargetedTsRepairRetryPrompt({ tsCode: 'TS7006' }))
  })
})
