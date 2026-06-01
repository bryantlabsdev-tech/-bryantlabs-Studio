import { TOOL_LOOP_SCHEMA } from '@/lib/agent/tool-schema/constants'
import { VALID_TOOLS_PROMPT_LIST } from '@/lib/agent/tool-loop/tool-names'

/** Hardened tool response contract (prose-first JSON is rejected by the parser). */
export const STRUCTURED_TOOL_RESPONSE_RULES = `STRUCTURED TOOL API (mandatory):
- Return exactly one JSON object per turn — no markdown fences, no TSX outside JSON strings.
- Required top-level fields: "tool" (string), "args" (object). Optional: "thought", "done".
- Allowed tools: ${VALID_TOOLS_PROMPT_LIST}
- Invalid shapes are rejected; use read_file before edit_file on existing paths.`

export const STRUCTURED_TOOL_JSON_SHAPE = TOOL_LOOP_SCHEMA

export function buildStructuredToolPromptBlock(): string {
  return [STRUCTURED_TOOL_RESPONSE_RULES, '', 'Shape:', STRUCTURED_TOOL_JSON_SHAPE].join('\n')
}

export { TOOL_LOOP_SCHEMA } from '@/lib/agent/tool-schema/constants'
