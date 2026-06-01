import { describe, expect, it } from 'vitest'
import {
  STRUCTURED_TOOL_JSON_SHAPE,
  buildStructuredToolPromptBlock,
} from '@/lib/agent/structured-tool-schema'
import { TOOL_LOOP_SCHEMA } from '@/lib/agent/tool-schema/constants'
import { assertToolSchemaInitialized } from '@/lib/agent/tool-schema/boot'

describe('structured-tool-schema', () => {
  it('loads without ReferenceError and defines TOOL_LOOP_SCHEMA', () => {
    expect(() => assertToolSchemaInitialized()).not.toThrow()
    expect(TOOL_LOOP_SCHEMA).toContain('"tool"')
    expect(STRUCTURED_TOOL_JSON_SHAPE).toBe(TOOL_LOOP_SCHEMA)
  })

  it('buildStructuredToolPromptBlock includes shape and rules', () => {
    const block = buildStructuredToolPromptBlock()
    expect(block).toContain('STRUCTURED TOOL API')
    expect(block).toContain('"tool"')
    expect(block).toContain('read_file')
  })
})
