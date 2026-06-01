import type { AgentToolName } from '@/types/tool-loop'

/** Only these tools exist in the agent loop — do not invent others. */
export const VALID_AGENT_TOOLS: readonly AgentToolName[] = [
  'read_file',
  'list_dir',
  'grep',
  'codebase_search',
  'edit_file',
  'run_terminal',
  'run_tests',
  'git_status',
  'git_diff',
  'read_diagnostics',
  'done',
] as const

export const VALID_TOOLS_PROMPT_LIST = VALID_AGENT_TOOLS.join(', ')

/** Map model hallucinations → registered tool. */
const TOOL_ALIASES: Record<string, AgentToolName> = {
  code_editor: 'edit_file',
  codeeditor: 'edit_file',
  editor: 'edit_file',
  write_file: 'edit_file',
  writefile: 'edit_file',
  patch_file: 'edit_file',
  patchfile: 'edit_file',
  modify_file: 'edit_file',
  modifyfile: 'edit_file',
  replace_file: 'edit_file',
  replacefile: 'edit_file',
  update_file: 'edit_file',
  edit: 'edit_file',
  apply_patch: 'edit_file',
  search: 'grep',
  search_code: 'grep',
  codebase_search: 'codebase_search',
  semantic_search: 'codebase_search',
  ripgrep: 'grep',
  run_tests: 'run_tests',
  test: 'run_tests',
  vitest: 'run_tests',
  git_status: 'git_status',
  git_diff: 'git_diff',
  run_command: 'run_terminal',
  terminal: 'run_terminal',
  shell: 'run_terminal',
  bash: 'run_terminal',
  read: 'read_file',
  readfile: 'read_file',
  list: 'list_dir',
  ls: 'list_dir',
  diagnostics: 'read_diagnostics',
  finish: 'done',
  complete: 'done',
}

function normalizeToolKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_')
}

export function isValidAgentTool(tool: string): tool is AgentToolName {
  return (VALID_AGENT_TOOLS as readonly string[]).includes(tool)
}

export interface ResolveToolResult {
  tool: AgentToolName | null
  /** Original name from model (if aliased) */
  aliasedFrom?: string
}

/**
 * Resolve model tool name to a registered tool.
 * Returns null if the name cannot be mapped.
 */
export function resolveAgentToolName(raw: unknown): ResolveToolResult {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { tool: null }
  }

  const key = normalizeToolKey(raw)
  if (isValidAgentTool(key)) {
    return { tool: key }
  }

  const alias = TOOL_ALIASES[key]
  if (alias) {
    return { tool: alias, aliasedFrom: raw.trim() }
  }

  return { tool: null }
}

/** Message injected when the model picks an unknown tool. */
export function unknownToolRetryMessage(invalidName: string): string {
  return (
    `Unknown tool "${invalidName}". You MUST use ONLY these exact tool names: ${VALID_TOOLS_PROMPT_LIST}. ` +
    `To change code, use edit_file (not code_editor, write_file, or patch_file). ` +
    `Return valid JSON with one of those tools.`
  )
}

function pickPathAlias(source: Record<string, unknown>): string | undefined {
  for (const key of [
    'path',
    'file',
    'filepath',
    'file_path',
    'filePath',
    'target',
    'filename',
  ]) {
    const v = source[key]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return undefined
}

/** Normalize common arg keys (models use file/path/target inconsistently). */
export function normalizeToolArgs(
  tool: AgentToolName,
  args?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!args) return args
  const out = { ...args }

  if (tool === 'edit_file') {
    if (!out.path) {
      const p = pickPathAlias(out)
      if (p) out.path = p
    }
    if (!out.find && typeof out.old_string === 'string') out.find = out.old_string
    if (!out.replace && typeof out.new_string === 'string') out.replace = out.new_string
    if (!out.find && typeof out.search === 'string') out.find = out.search
    if (!out.fullContent && typeof out.content === 'string' && !out.find) {
      out.fullContent = out.content
    }
    if (!out.summary && typeof out.description === 'string') out.summary = out.description
  }

  if (tool === 'read_file' || tool === 'list_dir') {
    if (!out.path) {
      const p = pickPathAlias(out)
      if (p) out.path = p
    }
  }

  if (tool === 'grep' || tool === 'codebase_search') {
    if (!out.query && typeof out.pattern === 'string') out.query = out.pattern
    if (!out.query && typeof out.search === 'string') out.query = out.search
    if (!out.query && typeof out.q === 'string') out.query = out.q
  }

  if (tool === 'run_tests' && !out.command && typeof out.script === 'string') {
    out.command = out.script
  }

  if (tool === 'git_diff' && typeof out.staged === 'string') {
    out.staged = out.staged === 'true'
  }

  if (tool === 'run_terminal') {
    if (!out.command && typeof out.cmd === 'string') out.command = out.cmd
    if (!out.command && typeof out.shell === 'string') out.command = out.shell
  }

  if (tool === 'done') {
    if (!out.summary && typeof out.message === 'string') out.summary = out.message
  }

  return out
}
