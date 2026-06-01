import type { AppSettings } from '@/types'
import type { ToolLoopProgressionTracker } from '@/lib/agent/tool-loop/tool-loop-progression'

const MAX_PROMPT_CONTENT = 12_000

export interface ProgressionFallbackEdit {
  tool: 'edit_file'
  args: Record<string, unknown>
}

export function buildStrictEditFilePrompt(path: string, content: string): string {
  const preview =
    content.length > MAX_PROMPT_CONTENT
      ? `${content.slice(0, MAX_PROMPT_CONTENT)}\n…(truncated)`
      : content
  return [
    `FORCED EDIT TURN — ${path}`,
    '',
    'You must call edit_file for this path. Do NOT call read_file again.',
    'Return only one valid edit_file JSON object (no prose).',
    '',
    'Prefer form B for broad UI rebuilds:',
    `{ "tool": "edit_file", "args": { "path": "${path}", "fullContent": "<entire file>", "allowFullRewrite": true, "summary": "…" } }`,
    '',
    'Or form A for a surgical change:',
    `{ "tool": "edit_file", "args": { "path": "${path}", "find": "…", "replace": "…", "summary": "…" } }`,
    '',
    '--- Current file content (already read) ---',
    preview,
  ].join('\n')
}

/** Disabled — BLAI does not apply canned progression templates. */
export async function resolveProgressionFallbackEdits(_opts: {
  objective: string
  projectId: string
  path: string
  progression: ToolLoopProgressionTracker
  settings?: AppSettings | null
}): Promise<ProgressionFallbackEdit[] | null> {
  return null
}
