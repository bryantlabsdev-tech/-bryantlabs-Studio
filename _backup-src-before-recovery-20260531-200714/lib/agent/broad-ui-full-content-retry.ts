import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import type { FileEditPolicyResolution } from '@/lib/agent/edit-policy-resolver'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { requiresBroadUiFullContentForm } from '@/lib/agent/broad-ui-edit-prompt'

export const BROAD_UI_RETRY_DIAGNOSTICS_LINE =
  'broadUiRebuildPromptUsed=true requiredForm=fullContent rejectedForms=findReplace'

export const BROAD_UI_MODEL_STALL_MS = 60_000
export const MAX_BROAD_UI_MODEL_STALLS = 2

export class BroadUiModelStallError extends Error {
  constructor() {
    super('model stalled waiting for fullContent')
    this.name = 'BroadUiModelStallError'
  }
}

export async function completeChatWithBroadUiStallGuard<T>(
  fn: () => Promise<T>,
  timeoutMs: number = BROAD_UI_MODEL_STALL_MS
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new BroadUiModelStallError()), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function emitBroadUiFullContentRetryDiagnostics(
  path: string,
  sink?: (message: string) => void
): void {
  const line = `[edit-policy:retry-prompt] path=${path} ${BROAD_UI_RETRY_DIAGNOSTICS_LINE}`
  if (sink) sink(line)
  else if (import.meta.env.DEV) console.debug(line)
}

export interface BroadUiStrictRetryOpts {
  path: string
  errors?: string[]
  /** 1 = first stall retry, 2+ = final stricter wording */
  stallAttempt?: number
}

/** Strict fullContent-only retry — no Form A / find+replace. */
export function buildBroadUiFullContentStrictRetryPrompt(
  opts: BroadUiStrictRetryOpts
): string {
  const norm = normalizeRepoPath(opts.path) || opts.path
  const isApp = isMainAppEntryPath(norm)
  const stallNote =
    opts.stallAttempt != null && opts.stallAttempt > 0
      ? `Model stalled (${opts.stallAttempt}/${MAX_BROAD_UI_MODEL_STALLS}) — respond immediately with fullContent JSON only.`
      : ''

  const rules = [
    'Rules (mandatory):',
    '- Do not use find.',
    '- Do not use replace.',
    '- Do not include markdown or code fences.',
    '- Return only valid JSON (one edit_file tool object).',
    ...(isApp
      ? [
          '- Do not return JSX only.',
          '- fullContent must be the entire file including export default function App().',
        ]
      : ['- fullContent must be the entire stylesheet file.']),
  ]

  const jsonBlock = isApp
    ? `{
  "tool": "edit_file",
  "args": {
    "path": "src/App.tsx",
    "fullContent": "ENTIRE_VALID_APP_TSX_FILE",
    "allowFullRewrite": true,
    "summary": "Replace App with calculator UI"
  }
}`
    : `{
  "tool": "edit_file",
  "args": {
    "path": "src/index.css",
    "fullContent": "ENTIRE_VALID_CSS_STYLESHEET",
    "allowFullRewrite": true,
    "summary": "Replace styles with calculator layout"
  }
}`

  return [
    'BROAD UI REBUILD — FULL FILE REPLACEMENT (fullContent only)',
    stallNote,
    '',
    ...(opts.errors?.length
      ? ['Issues:', ...opts.errors.map((e) => `- ${e}`), '']
      : []),
    ...rules,
    '',
    'Return ONLY this JSON shape (replace ENTIRE_* with the real file body):',
    jsonBlock,
    '',
    `[edit-policy] ${BROAD_UI_RETRY_DIAGNOSTICS_LINE}`,
  ]
    .filter(Boolean)
    .join('\n')
}

export function broadUiFullContentRetryForPolicy(
  path: string,
  policy: FileEditPolicyResolution | undefined,
  reason?: string,
  opts?: { stallAttempt?: number; onDiagnostic?: (line: string) => void }
): string | null {
  if (!requiresBroadUiFullContentForm(policy)) return null
  emitBroadUiFullContentRetryDiagnostics(path, opts?.onDiagnostic)
  return buildBroadUiFullContentStrictRetryPrompt({
    path,
    errors: reason ? [reason] : [],
    stallAttempt: opts?.stallAttempt,
  })
}
