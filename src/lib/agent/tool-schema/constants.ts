import { VALID_TOOLS_PROMPT_LIST } from '@/lib/agent/tool-loop/tool-names'

/**
 * Canonical tool-loop JSON shape (no imports from prompt or structured-tool-schema).
 * Declared here to avoid circular initialization with prompt.ts.
 */
export const TOOL_LOOP_SCHEMA = `{
  "thought": "one short sentence — why this step",
  "tool": "<one of: ${VALID_TOOLS_PROMPT_LIST}>",
  "args": { },
  "done": false
}`
