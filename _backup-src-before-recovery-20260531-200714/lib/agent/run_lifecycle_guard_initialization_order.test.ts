import { describe, it, expect, vi } from 'vitest'
import {
  createRunLifecycleGuard,
  RunLifecycleGuard,
} from '@/lib/agent/run-lifecycle-guard'
import type { StreamEntry } from '@/types/agent-run'

/** Mirrors executeAgentRun wiring: logger before guard, emit after guard. */
function wireRunLifecycleLikeRunEngine(
  onStream: (entry: StreamEntry) => void
): {
  guard: RunLifecycleGuard
  emit: (type: StreamEntry['type'], message: string) => void
  logs: string[]
} {
  const logs: string[] = []
  const streamStatus = (message: string) => {
    logs.push(message)
    onStream({ id: 'e1', ts: Date.now(), type: 'status', message })
  }

  const guard = createRunLifecycleGuard({
    runId: 'run-init',
    startedAt: Date.now(),
    wallClockMs: 60_000,
    onLog: streamStatus,
  })

  const emit = (type: StreamEntry['type'], message: string) => {
    guard.noteLog(message)
    onStream({ id: 'e2', ts: Date.now(), type, message })
  }

  return { guard, emit, logs }
}

describe('run lifecycle guard initialization order', () => {
  it('constructs guard when onLog exists before guard wiring', () => {
    const { guard, logs } = wireRunLifecycleLikeRunEngine(() => {})
    expect(guard).toBeInstanceOf(RunLifecycleGuard)
    expect(logs).toContain('runTimeoutStarted=true timeoutMs=60000')
    expect(logs.some((l) => l.startsWith('noProgressWatchdogStarted=true'))).toBe(true)
    expect(logs.some((l) => l.startsWith('meaningfulProgress stage=run_started'))).toBe(
      true
    )
  })

  it('emit exists and works after guard without TDZ', () => {
    const streamed: StreamEntry[] = []
    const { emit, guard } = wireRunLifecycleLikeRunEngine((e) => streamed.push(e))
    expect(() => emit('action', 'Plan ready: test')).not.toThrow()
    expect(streamed.some((e) => e.message === 'Plan ready: test')).toBe(true)
    expect(() => guard.noteLog('appliedFile=src/App.tsx')).not.toThrow()
  })

  it('throws when guard is created without a logger', () => {
    expect(() =>
      createRunLifecycleGuard({
        runId: 'x',
        startedAt: Date.now(),
        wallClockMs: 1000,
        onLog: undefined as unknown as (line: string) => void,
      })
    ).toThrow('RunLifecycleGuard initialized before logger creation')
  })

  it('does not reference emit before initialization (no TDZ on startup logs)', () => {
    const onStream = vi.fn()
    expect(() => wireRunLifecycleLikeRunEngine(onStream)).not.toThrow()
    expect(onStream).toHaveBeenCalled()
  })
})
