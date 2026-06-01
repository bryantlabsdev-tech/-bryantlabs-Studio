import { describe, expect, it } from 'vitest'
import { shouldTrySingleQuoteRepair } from '@/lib/agent/tool-loop/tool-loop-parse'
import {
  buildStructuredToolPromptBlock,
  TOOL_LOOP_SCHEMA,
} from '@/lib/agent/structured-tool-schema'
import { mergeShadowIntoComposerVerification } from '@/lib/agent/shadow-verify'

describe('Phase 3 — architecture', () => {
  it('gates destructive single-quote JSON repair', () => {
    expect(shouldTrySingleQuoteRepair(`{ 'tool': 'read_file', 'args': {} }`)).toBe(true)
    expect(shouldTrySingleQuoteRepair(`{ "tool": "read_file", "args": {} }`)).toBe(false)
    expect(shouldTrySingleQuoteRepair(`{ "tool": "edit_file", "args": { "find": "it's" } }`)).toBe(
      false
    )
  })

  it('structured tool prompt includes allowed tools', () => {
    expect(TOOL_LOOP_SCHEMA).toContain('"tool"')
    const block = buildStructuredToolPromptBlock()
    expect(block).toContain('read_file')
    expect(block).toContain('edit_file')
  })

  it('merges shadow summary into composer verification', () => {
    const merged = mergeShadowIntoComposerVerification(
      { ok: true, diagnostics: [], message: 'Verification passed' },
      {
        before: null,
        after: { ok: true, buttons: [], inputs: [], visibleText: [], classCounts: {} },
        diff: {
          ok: true,
          skipped: false,
          layoutChanged: true,
          buttonDelta: 2,
          inputDelta: 0,
          newClasses: ['calc-grid'],
          removedClasses: [],
          summary: 'Preview DOM changed (buttons +2)',
        },
      }
    )
    expect(merged.message).toContain('Preview DOM changed')
  })
})
