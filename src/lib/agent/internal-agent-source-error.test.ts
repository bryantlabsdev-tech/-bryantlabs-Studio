import { describe, expect, it } from 'vitest'
import {
  isInternalAgentSourceError,
  parseInternalAgentSourceError,
  internalAgentSourceErrorSignature,
  formatInternalAgentSourceErrorLog,
} from '@/lib/agent/internal-agent-source-error'
import { InternalAgentSourceErrorTracker } from '@/lib/agent/internal-agent-source-error-tracker'

describe('internal-agent-source-error', () => {
  const sample =
    "The requested module '/src/lib/agent/broad-ui-full-content-recovery.ts' does not provide an export named 'FAILED_NO_FULL_CONTENT_REASON'"

  it('detects agent module export mismatch', () => {
    expect(isInternalAgentSourceError(new Error(sample))).toBe(true)
  })

  it('parses missing export and module path', () => {
    const parsed = parseInternalAgentSourceError(new Error(sample))
    expect(parsed?.kind).toBe('internal_agent_source_error')
    expect(parsed?.missingExport).toBe('FAILED_NO_FULL_CONTENT_REASON')
    expect(parsed?.modulePath).toBe('src/lib/agent/broad-ui-full-content-recovery.ts')
  })

  it('formats structured log line', () => {
    const parsed = parseInternalAgentSourceError(new Error(sample))!
    const line = formatInternalAgentSourceErrorLog(parsed, { selfRepairStarted: true })
    expect(line).toContain('internal_agent_source_error=true')
    expect(line).toContain('missingExport=FAILED_NO_FULL_CONTENT_REASON')
    expect(line).toContain('modulePath=src/lib/agent/broad-ui-full-content-recovery.ts')
    expect(line).toContain('selfRepairStarted=true')
  })

  it('stops generation retries after duplicate signature', () => {
    const parsed = parseInternalAgentSourceError(new Error(sample))!
    const tracker = new InternalAgentSourceErrorTracker()
    expect(tracker.shouldStopGenerationRetries(parsed)).toBe(false)
    expect(tracker.shouldStopGenerationRetries(parsed)).toBe(true)
    expect(internalAgentSourceErrorSignature(parsed)).toContain('FAILED_NO_FULL_CONTENT_REASON')
  })

  it('ignores unrelated user app errors', () => {
    expect(
      isInternalAgentSourceError(
        new Error("Cannot find module './components/GasForm.tsx'")
      )
    ).toBe(false)
  })

  it('detects Vite path externalized errors in agent code', () => {
    expect(
      isInternalAgentSourceError(
        new Error(
          'Module "path" has been externalized for browser compatibility. Cannot access "path.join" in client code at internal-agent-self-repair.ts'
        )
      )
    ).toBe(true)
  })
})
