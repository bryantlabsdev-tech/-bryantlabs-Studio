import { describe, expect, it } from 'vitest'
import { parseTestFailures } from '@/lib/agent/test-runner'

describe('test-runner', () => {
  it('extracts failure blocks from vitest output', () => {
    const output = `
 FAIL  src/foo.test.ts > adds numbers
AssertionError: expected 2 to be 3
 ❯ src/foo.test.ts:12:5
`
    const failures = parseTestFailures(output)
    expect(failures.length).toBeGreaterThan(0)
    expect(failures[0]).toMatch(/FAIL|AssertionError/i)
  })
})
