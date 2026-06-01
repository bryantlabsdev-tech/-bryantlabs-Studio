import { buildSurgicalPatchPromptRules } from '@/lib/agent/surgical-patch'
import type { EditPolicy } from '@/lib/agent/edit-policy'
import { buildEditPolicyPromptBlock, buildJsxRulesForPolicy } from '@/lib/agent/edit-policy'
import {
  EDIT_FILE_TURN_REMINDER,
  EDIT_FILE_TURN_REMINDER_SURGICAL,
  buildEditFileTurnReminderForRun,
} from '@/lib/agent/tool-loop/edit-file-args'
import { buildScopedFilesPromptBlock } from '@/lib/agent/tool-loop/scope-files'
import { buildStructuredToolPromptBlock } from '@/lib/agent/structured-tool-schema'
import { TOOL_LOOP_SCHEMA } from '@/lib/agent/tool-schema/constants'

export { EDIT_FILE_TURN_REMINDER, EDIT_FILE_TURN_REMINDER_SURGICAL, buildEditFileTurnReminderForRun }
export { TOOL_LOOP_SCHEMA } from '@/lib/agent/tool-schema/constants'

const TOOL_EXAMPLES = `
REQUIRED ARGS — every tool call must include args (never empty {} for file tools):

read_file:
{ "tool": "read_file", "args": { "path": "src/App.tsx" } }

edit_file — FORM A (default, surgical find/replace):
{ "tool": "edit_file", "args": { "path": "src/App.tsx", "find": "  const [n, setN] = useState(0)", "replace": "  const [n, setN] = useState(0)\\n  const [op, setOp] = useState('+')", "summary": "add op state" } }

edit_file — FORM A (React JSX — one element):
{ "tool": "edit_file", "args": { "path": "src/App.tsx", "find": "<button onClick={saveProfile}>Save</button>", "replace": "<button onClick={() => saveProfile()}>Save</button>", "summary": "wire save button" } }

edit_file — FORM B (new file only):
{ "tool": "edit_file", "args": { "path": "src/utils/math.ts", "fullContent": "export function add(a: number, b: number) { return a + b }\\n", "summary": "create helper" } }

edit_file — line-range retry (converted to find+replace automatically):
{ "tool": "edit_file", "args": { "path": "src/App.tsx", "lineStart": 42, "lineEnd": 44, "replace": "fixed lines", "summary": "fix JSX line" } }

list_dir:
{ "tool": "list_dir", "args": { "path": "src" } }

grep:
{ "tool": "grep", "args": { "query": "useState" } }

codebase_search (semantic + keyword — prefer over grep for "where is X"):
{ "tool": "codebase_search", "args": { "query": "settings form state update flow" } }

run_terminal:
{ "tool": "run_terminal", "args": { "command": "npm run build" } }

read_diagnostics:
{ "tool": "read_diagnostics", "args": {} }

done:
{ "tool": "done", "args": { "summary": "brief completion note" }, "done": true }
`

const REPO_INTELLIGENCE_RULES = `
REPO-AWARE BEHAVIOR (like Cursor):
- Use codebase_search to find relevant files before editing unfamiliar areas
- Use run_tests after substantive edits; fix failures before done
- Use git_status / git_diff to see what changed
- Before edit_file, the system auto-gathers symbols, imports, related files, and JSX return() context
- Prefer the smallest safe edit: find/replace or narrow lineStart/lineEnd — never rewrite whole components
- If validation fails, the next attempt uses a DIFFERENT strategy (smaller scope → line-range → minimal)
- Never repeat a strategy that already failed on the same file
- read_file output includes repo context — use it to copy exact find text
`

const JSX_SAFETY_RULES = `
REACT / JSX SAFE MODE (.tsx, .jsx) — default for all component edits:
- ALWAYS use surgical find+replace — smallest fragment that fixes the issue
- NEVER rewrite the entire component, entire return(), or whole file
- NEVER use fullContent on .tsx/.jsx unless creating a brand-new file (or user explicitly requests full rewrite + allowFullRewrite: true)
- Preserve JSX hierarchy, indentation, matching open/close tags, and fragment pairs <> </>
- Preserve imports and hooks unless the task requires changing them
- targetKind: "jsx" for UI changes; targetSymbol = component tag name
- Copy "find" verbatim from read_file — include enough context to be unique (usually 1–8 lines)

FORBIDDEN for React files:
- Replacing entire return (...) block
- Replacing export default function ... { ... } wholesale
- find strings longer than ~15 lines or >30% of the file

RETRY STRATEGY (when validation fails):
- Retry 1: smaller JSX patch (max ~6 line find)
- Retry 2: lineStart + lineEnd + replace (3–8 lines only)
- Retry 3: single-tag or single-line incremental fix only
`

export function buildToolLoopSystemPrompt(
  rules: string,
  opts?: { allowedEditFiles?: string[]; editPolicy?: EditPolicy }
): string {
  const scopeBlock = buildScopedFilesPromptBlock(opts?.allowedEditFiles ?? [])
  const policy = opts?.editPolicy
  const policyBlock = policy ? buildEditPolicyPromptBlock(policy) : ''
  const jsxRules =
    policy?.kind === 'broad_rebuild'
      ? buildJsxRulesForPolicy(policy)
      : JSX_SAFETY_RULES

  return `You are an autonomous coding agent running fully locally on the user's Mac (no cloud backend).
Work in small steps using ONE tool per response.

STRICT TOOL-ONLY MODE (non-negotiable):
- Return ONLY valid JSON — one object per response
- NO markdown, NO code fences, NO prose, NO explanations before or after JSON
- NO raw TSX/TypeScript source outside JSON string values
- Start with { and end with }
- Violations cause automatic retry and run failure

${buildStructuredToolPromptBlock()}

Return ONLY valid JSON matching:
${TOOL_LOOP_SCHEMA}
${TOOL_EXAMPLES}
${scopeBlock}
${REPO_INTELLIGENCE_RULES}
${jsxRules}
${policyBlock}

ALLOWED TOOLS (use these exact names only — no other tool names exist):
- read_file — REQUIRED args.path (e.g. "src/App.tsx")
- list_dir — args.path optional directory prefix (default "")
- grep — REQUIRED args.query
- edit_file — REQUIRED args.path + find+replace (preferred) OR narrow lineStart/lineEnd; fullContent only for new files
- run_terminal — REQUIRED args.command
- read_diagnostics — args {} (no path)
- done — REQUIRED args.summary and "done": true

Path aliases are normalized (file, filepath, target → path) but you must still provide a path string.

FORBIDDEN tool names (not registered — will fail): code_editor, editor, write_file, patch_file, modify_file, replace_file, apply_patch.

Rules:
- To edit source code, always use edit_file with a non-empty path
- Read each file with read_file before editing — note component/return() boundaries in the response
- After read_file succeeds, you MUST call edit_file on that path next — never read the same file twice without editing
- One file per edit_file call
- ${buildSurgicalPatchPromptRules().trim()}
- Do not repeat failed approaches from RUN MEMORY
- When build errors exist, use read_diagnostics then edit_file on the reported file
- Never call read_file or edit_file with empty args — validation will reject and retry

EDIT VALIDATION RECOVERY:
- Failed edits are NOT applied — you get line hints and a retry strategy
- Follow the retry strategy message exactly (smaller scope → line-range → minimal incremental)
- After 3 failures the run escalates to the user
${rules ? `\nProject rules:\n${rules}` : ''}`
}
