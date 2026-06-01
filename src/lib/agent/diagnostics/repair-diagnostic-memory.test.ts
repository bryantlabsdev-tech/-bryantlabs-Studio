import { describe, it, expect } from 'vitest'
import {
  recordTsRepairAttempt,
  getNextRepairStrategy,
  isRepeatedTsErrorSignature,
} from '@/lib/agent/diagnostics/repair-diagnostic-memory'
import { createEmptyTaskMemory } from '@/lib/agent/run-memory'

describe('repair-diagnostic-memory', () => {
  it('escalates from full_regeneration to targeted_patch', () => {
    let memory = createEmptyTaskMemory()
    const sig = 'TS7006:src/App.tsx:12:implicit_any_parameter:value'
    memory = recordTsRepairAttempt(memory, sig, 'full_regeneration', true)
    const next = getNextRepairStrategy({
      memory,
      signature: sig,
      current: 'full_regeneration',
    })
    expect(next).toBe('targeted_patch')
  })

  it('detects repeated signatures', () => {
    let memory = createEmptyTaskMemory()
    const sig = 'TS7006:src/App.tsx:12:implicit_any_parameter:value'
    memory = recordTsRepairAttempt(memory, sig, 'targeted_patch', true)
    memory = recordTsRepairAttempt(memory, sig, 'targeted_patch', true)
    expect(isRepeatedTsErrorSignature(memory, sig)).toBe(true)
  })
})
