import { TOOL_LOOP_SCHEMA } from '@/lib/agent/tool-schema/constants'

/**
 * Validates tool schema constants at startup. Throws with a readable message if broken.
 */
export function assertToolSchemaInitialized(): void {
  if (typeof TOOL_LOOP_SCHEMA !== 'string' || !TOOL_LOOP_SCHEMA.trim()) {
    throw new Error('BLAI tool schema failed to load: TOOL_LOOP_SCHEMA is empty.')
  }
  if (!TOOL_LOOP_SCHEMA.includes('"tool"')) {
    throw new Error('BLAI tool schema failed to load: TOOL_LOOP_SCHEMA is missing required "tool" field.')
  }
}

export function getToolSchemaBootError(): string | null {
  try {
    assertToolSchemaInitialized()
    return null
  } catch (e) {
    return e instanceof Error ? e.message : 'BLAI tool schema failed to load.'
  }
}
