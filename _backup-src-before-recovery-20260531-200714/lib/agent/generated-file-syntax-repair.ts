import type { AppSettings } from '@/types'
import type { AgentPatch } from '@/types/agent'
import { completeChatForAgent } from '@/lib/agent/agent-ai'
import {
  applyGreenfieldBundleFile,
  type ApplyGreenfieldBundleFileResult,
} from '@/lib/agent/bundle-file-apply'
import {
  fetchRawFileContent,
  type BroadUiDirectLogSink,
} from '@/lib/agent/broad-ui-direct-generation'
import {
  detectInvalidJsxDomTypeTags,
  hasDefaultExport,
  jsxTagsBalanced,
} from '@/lib/agent/run-created-component-edit'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { isTsxPath, parseTsxOfficial } from '@/lib/agent/tsx-official-parse'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import { stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { invokeWithCloudFileTimeout } from '@/lib/agent/cloud-direct-gen-timeout'
import { invokeWithLocalFileTimeout } from '@/lib/agent/local-direct-gen-timeout'
const SYNTAX_REPAIR_TIMEOUT_MS = 90_000
import { applyGreenfieldStreamOptions } from '@/lib/agent/greenfield-run-policy'
import type { AIProviderId } from '@/lib/ai/types'

export const GENERATED_FILE_SYNTAX_REPAIR_CLASS = 'generated_file_syntax_repair'
export const GENERATED_FILE_SYNTAX_REPAIR_FAILED = 'generated_file_syntax_repair_failed'

export type GeneratedFileSyntaxRepairReason =
  | 'jsx_unclosed_tag'
  | 'jsx_unterminated'
  | 'jsx_unexpected_token'
  | 'jsx_adjacent_elements'
  | 'jsx_fragment_required'
  | 'ts_syntax_error'
  | 'parser_syntax_error'

const SYNTAX_ERROR_PATTERNS: Array<{ re: RegExp; reason: GeneratedFileSyntaxRepairReason }> = [
  { re: /no corresponding closing tag/i, reason: 'jsx_unclosed_tag' },
  { re: /Unterminated JSX/i, reason: 'jsx_unterminated' },
  { re: /Unexpected token/i, reason: 'jsx_unexpected_token' },
  { re: /Adjacent JSX elements/i, reason: 'jsx_adjacent_elements' },
  { re: /must have one parent element/i, reason: 'jsx_fragment_required' },
  { re: /JSX expressions must have one parent/i, reason: 'jsx_fragment_required' },
  { re: /Declaration or statement expected/i, reason: 'ts_syntax_error' },
  { re: /TSX parse failed/i, reason: 'parser_syntax_error' },
  { re: /JSX tags are not balanced/i, reason: 'jsx_unclosed_tag' },
  { re: /HTML\*Element types/i, reason: 'jsx_unclosed_tag' },
  { re: /parser error/i, reason: 'parser_syntax_error' },
]

export function isGeneratedFileSyntaxRepairable(reason: string): boolean {
  const text = reason.trim()
  if (!text) return false
  return SYNTAX_ERROR_PATTERNS.some(({ re }) => re.test(text))
}

export function classifyGeneratedFileSyntaxRepairReason(
  errors: string[]
): GeneratedFileSyntaxRepairReason {
  const joined = errors.join(' ')
  for (const { re, reason } of SYNTAX_ERROR_PATTERNS) {
    if (re.test(joined)) return reason
  }
  return 'parser_syntax_error'
}

export function validateGeneratedFileSyntax(
  path: string,
  rawContent: string
): { ok: boolean; content: string; errors: string[] } {
  const norm = normalizeRepoPath(path) || path
  const errors: string[] = []

  if (!rawContent.trim()) {
    return { ok: false, content: rawContent, errors: ['empty file content'] }
  }

  if (!isReactFile(norm) && !isTsxPath(norm)) {
    return { ok: true, content: rawContent, errors: [] }
  }

  const pre = preflightTsxForWrite(norm, rawContent)
  const content = pre.content

  if (isTsxPath(norm) && !hasDefaultExport(content)) {
    errors.push('Missing export default (component must include export default).')
  }

  const domAlias = detectInvalidJsxDomTypeTags(content)
  if (domAlias) errors.push(domAlias)

  const jsx = jsxTagsBalanced(content)
  if (!jsx.ok) {
    errors.push(jsx.detail ?? 'JSX tags are not balanced.')
  }

  if (!pre.validation.ok) {
    for (const d of pre.validation.diagnostics) {
      errors.push(d.message)
    }
  }

  const official = parseTsxOfficial(norm, content)
  if (!official.ok) {
    for (const d of official.diagnostics) {
      errors.push(d.message)
    }
  }

  return { ok: errors.length === 0, content, errors }
}

export function buildGeneratedFileSyntaxRepairPrompt(opts: {
  path: string
  objective: string
  fullContent: string
  errors: string[]
  repairReason: GeneratedFileSyntaxRepairReason
}): string {
  const norm = normalizeRepoPath(opts.path) || opts.path
  const diag = opts.errors.map((e) => `- ${e}`).join('\n')
  return [
    `Fix syntax/JSX errors in ${norm} only.`,
    `Repair class: ${GENERATED_FILE_SYNTAX_REPAIR_CLASS}`,
    `Repair reason: ${opts.repairReason}`,
    '',
    'Return ONLY the complete corrected file.',
    'No JSON. No markdown fences. No explanation.',
    'Use lowercase JSX tags only (<form>, not <HTMLFormElement>).',
    'Every JSX element must have a matching closing tag.',
    'Include export default for React components.',
    '',
    'Parser / validation errors:',
    diag,
    '',
    'Broken file (fix and return full corrected source):',
    opts.fullContent.trim(),
    '',
    `App task context: ${opts.objective}`,
  ].join('\n')
}

export function formatGeneratedFileSyntaxRepairStartedLog(
  path: string,
  repairReason: GeneratedFileSyntaxRepairReason
): string {
  return `generatedFileSyntaxRepairStarted path=${normalizeRepoPath(path)} repairReason=${repairReason}`
}

export interface RepairGeneratedFileSyntaxOpts {
  path: string
  fullContent: string
  diagnostics: string[]
  objective: string
  settings: AppSettings
  projectId: string
  sessionId: string
  allowDiskApply: boolean
  providerId?: string
  useCloud?: boolean
  maxAttempts?: number
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: string[]
  onLog?: (line: string) => void
}

export interface RepairGeneratedFileSyntaxResult {
  ok: boolean
  patch?: AgentPatch
  reason?: string
  attempts: number
  repairReason: GeneratedFileSyntaxRepairReason
}

async function fetchRepairedFileContent(opts: {
  path: string
  prompt: string
  settings: AppSettings
  useCloud: boolean
  providerId: AIProviderId
  timeoutMs: number
}): Promise<string | null> {
  const messages = [
    {
      role: 'system' as const,
      content:
        'You fix syntax errors in a single source file. Output only the full corrected file. No markdown.',
    },
    { role: 'user' as const, content: opts.prompt },
  ]

  const streamOpts = applyGreenfieldStreamOptions(
    {
      mode: 'ask-repo',
      requestKind: 'patch',
      broadRebuild: true,
      forceCloud: opts.useCloud,
      preferredCloud: opts.useCloud && opts.providerId !== 'ollama' ? opts.providerId : undefined,
      numPredict: 8192,
    },
    { scaffoldMode: true, settings: opts.settings }
  )

  try {
    const raw = opts.useCloud
      ? await invokeWithCloudFileTimeout(
          ({ signal }) =>
            completeChatForAgent(opts.settings, messages, { ...streamOpts, signal }),
          { path: opts.path, provider: opts.providerId, timeoutMs: opts.timeoutMs }
        )
      : await invokeWithLocalFileTimeout(
          ({ signal }) =>
            completeChatForAgent(opts.settings, messages, { ...streamOpts, signal }),
          { path: opts.path, provider: 'ollama', timeoutMs: opts.timeoutMs }
        )
    return stripMarkdownFences(raw)
  } catch {
    return null
  }
}

/**
 * One-file syntax repair after bundle generation — does not regenerate the whole app.
 */
export async function repairGeneratedFileSyntax(
  opts: RepairGeneratedFileSyntaxOpts
): Promise<RepairGeneratedFileSyntaxResult> {
  const path = normalizeRepoPath(opts.path) || opts.path
  const repairReason = classifyGeneratedFileSyntaxRepairReason(opts.diagnostics)
  const maxAttempts = opts.maxAttempts ?? 2
  const useCloud = opts.useCloud ?? opts.providerId !== 'ollama'
  const providerId = (opts.providerId ?? (useCloud ? 'gemini' : 'ollama')) as AIProviderId

  opts.onLog?.(formatGeneratedFileSyntaxRepairStartedLog(path, repairReason))

  let lastErrors = opts.diagnostics
  let lastReason = GENERATED_FILE_SYNTAX_REPAIR_FAILED

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const prompt = buildGeneratedFileSyntaxRepairPrompt({
      path,
      objective: opts.objective,
      fullContent: opts.fullContent,
      errors: lastErrors,
      repairReason,
    })

    let candidate =
      (await fetchRepairedFileContent({
        path,
        prompt,
        settings: opts.settings,
        useCloud,
        providerId,
        timeoutMs: SYNTAX_REPAIR_TIMEOUT_MS,
      })) ?? null

    if (!candidate?.trim()) {
      const logSink: BroadUiDirectLogSink | undefined = opts.onLog
        ? {
            onStream: (_t, m) => opts.onLog?.(m),
            onDiagnostic: (m) => opts.onLog?.(m),
          }
        : undefined
      const fallback = await fetchRawFileContent({
        settings: opts.settings,
        path,
        objective: opts.objective,
        validationErrors: lastErrors,
        regenerationAttempt: attempt,
        useCloud,
        providerId,
        log: logSink,
      })
      candidate = fallback.kind === 'ok' ? fallback.raw : null
    }

    if (!candidate?.trim()) {
      lastReason = 'provider_returned_empty_repair'
      continue
    }

    const validated = validateGeneratedFileSyntax(path, candidate)
    if (!validated.ok) {
      lastErrors = validated.errors
      lastReason = validated.errors.join('; ')
      opts.onLog?.(`generatedFileSyntaxRepairPassed=false attempt=${attempt}`)
      continue
    }

    const applied: ApplyGreenfieldBundleFileResult = await applyGreenfieldBundleFile({
      projectId: opts.projectId,
      sessionId: opts.sessionId,
      path,
      fullContent: validated.content,
      objective: opts.objective,
      allowDiskApply: opts.allowDiskApply,
      runCreatedFiles: opts.runCreatedFiles,
      runCreatedFilePaths: opts.runCreatedFilePaths,
      summary: `${GENERATED_FILE_SYNTAX_REPAIR_CLASS} (${repairReason})`,
      onLog: opts.onLog,
    })

    if (!applied.ok) {
      lastReason = applied.reason ?? 'apply_failed_after_repair'
      lastErrors = [lastReason]
      opts.onLog?.(`generatedFileSyntaxRepairApplied=false attempt=${attempt}`)
      continue
    }

    opts.onLog?.('generatedFileSyntaxRepairApplied=true')
    opts.onLog?.('generatedFileSyntaxRepairPassed=true')
    return {
      ok: true,
      patch: applied.patch,
      attempts: attempt,
      repairReason,
    }
  }

  return {
    ok: false,
    reason: `${GENERATED_FILE_SYNTAX_REPAIR_FAILED}: ${lastReason}`,
    attempts: maxAttempts,
    repairReason,
  }
}
