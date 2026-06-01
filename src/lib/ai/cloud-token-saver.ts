import type { AppSettings } from '@/types'
import type { AgentPlan } from '@/types/agent'
import type { ChatCompletionMessage, AIProviderId, AIRequestKind } from '@/lib/ai/types'
import { estimateTokens } from '@/lib/performance/tier'
import { extractScopedEditFiles } from '@/lib/agent/tool-loop/scope-files'
import {
  applyFileSlicingToMessages,
  type FileSliceDiagnostics,
  aggregateSliceReduction,
} from '@/lib/ai/cloud-file-slice'

export const CLOUD_PROMPT_TOO_LARGE_MESSAGE =
  'Cloud request too large — reduce context or approve full context.'

const FILE_PATH_RE =
  /([\w./-]+\.(?:tsx?|jsx?|css|scss|json|html|md|vue|svelte))/gi

const MICRO_EDIT_HINT_RE =
  /\b(change|update|fix|adjust|tweak|set|make)\s+(the\s+)?(color|font|padding|margin|background|border|width|height|size|spacing|opacity|radius)\b/i

const BROAD_TASK_RE =
  /\b(dashboard|rebuild|from scratch|full (ui|app|page)|refactor (all|entire)|migrate|rewrite)\b/i

const TELEMETRY_BLOCK_RE =
  /\b(?:Run telemetry|tool-loop telemetry|Parse telemetry|Model telemetry)[^\n]*[\s\S]*?(?=\n\n[A-Z]|\n\n$|$)/gi

const DEBUG_LOG_BLOCK_RE =
  /\[(?:DEBUG|TRACE|PERF)\][^\n]*\n?/gi

const PREVIEW_DOM_BLOCK_RE =
  /(?:^|\n)#{1,3}\s*Preview DOM[\s\S]*?(?=\n#{1,3}\s|\n\n[A-Z][a-z]+:|$)/gim

const FULL_RUN_LOG_RE =
  /(?:^|\n)(?:STREAM LOG|RUN LOG|FULL (?:OUTPUT|LOG))[\s\S]*?(?=\n\n|$)/gim

const STACK_TRACE_RE = /(?:at\s+[\w./<>]+\([^)]*\)\n?)+/g

export type CloudTokenSaverProvider = Extract<
  AIProviderId,
  'gemini' | 'openrouter' | 'groq' | 'anthropic'
>

export interface CloudTokenCaps {
  default: number
  withApproval: number
}

export const DEFAULT_CLOUD_TOKEN_CAPS: Record<CloudTokenSaverProvider, CloudTokenCaps> = {
  gemini: { default: 16_000, withApproval: 32_000 },
  anthropic: { default: 18_000, withApproval: 48_000 },
  openrouter: { default: 14_000, withApproval: 28_000 },
  groq: { default: 14_000, withApproval: 28_000 },
}

export interface MicroEditRouting {
  isMicroEdit: boolean
  targetFiles: string[]
  skipBroadPlanning: boolean
  minimalPrompt: boolean
}

export interface CloudPromptEstimate {
  estimatedTokens: number
  provider: CloudTokenSaverProvider
  model: string
  contextReason: string
  filesIncluded: string[]
  trimmed: boolean
  overCap: boolean
  maxTokens: number
  fileSlices?: FileSliceDiagnostics[]
  sliceReductionPercent?: number
}

export interface CloudTokenSaverPrepareOptions {
  task?: string
  isRetry?: boolean
  needsDomVerification?: boolean
  targetFiles?: string[]
  requestKind?: AIRequestKind
  approveFullContext?: boolean
  maxRepoFiles?: number
  /** Tighter caps for lightweight / rate-limit recovery passes */
  lightweightCloud?: boolean
  /** Skip selective file slicing (e.g. user approved full context) */
  skipFileSlicing?: boolean
}

export interface CloudPrepareResult {
  messages: ChatCompletionMessage[]
  estimate: CloudPromptEstimate
  blocked: boolean
}

/** Cloud Token Saver is ON by default; set cloudTokenSaverDisabled to turn off. */
export function isCloudTokenSaverEnabled(settings: AppSettings): boolean {
  return settings.cloudTokenSaverDisabled !== true
}

export function hasCloudFullContextApproval(settings: AppSettings): boolean {
  const at = settings.cloudFullContextApprovedAt
  if (typeof at !== 'number' || at <= 0) return false
  return Date.now() - at < 60 * 60 * 1000
}

function normalizeTaskText(text: string): string {
  return text.replace(/[—–]/g, ' - ')
}

function cleanExtractedPath(raw: string): string | null {
  const trimmed = raw.replace(/^\.\//, '').replace(/^\/+/, '').trim()
  const m = trimmed.match(
    /^([\w./-]+\.(?:tsx?|jsx?|css|scss|json|html|md|vue|svelte))(?:\s|$|[-–—])/i
  )
  if (m) return m[1]
  if (/^[\w./-]+\.(?:tsx?|jsx?|css|scss|json|html|md|vue|svelte)$/i.test(trimmed)) {
    return trimmed
  }
  return null
}

export function extractLikelyTargetFiles(text: string): string[] {
  const found: string[] = []
  let m: RegExpExecArray | null
  const re = new RegExp(FILE_PATH_RE.source, 'gi')
  while ((m = re.exec(normalizeTaskText(text))) !== null) {
    const path = cleanExtractedPath(m[1])
    if (path && !found.includes(path)) found.push(path)
  }
  return found
}

export function detectMicroEditTask(
  task: string,
  scopedFiles?: string[]
): MicroEditRouting {
  const normalizedTask = normalizeTaskText(task)
  const scoped = scopedFiles ?? extractScopedEditFiles(normalizedTask)
  const mentioned = extractLikelyTargetFiles(normalizedTask)
  const targetFiles = [
    ...new Set(
      [...scoped, ...mentioned]
        .map((p) => cleanExtractedPath(p))
        .filter((p): p is string => Boolean(p))
    ),
  ].slice(0, 3)

  const hasMicroHint = MICRO_EDIT_HINT_RE.test(normalizedTask)
  const isBroad = BROAD_TASK_RE.test(normalizedTask)
  const singleFile = targetFiles.length === 1
  const smallCss =
    targetFiles.length === 1 && /\.css$/i.test(targetFiles[0]) && !isBroad
  const smallTsx =
    targetFiles.length === 1 &&
    /\.tsx?$/i.test(targetFiles[0]) &&
    (hasMicroHint || /\bonly\b/i.test(normalizedTask)) &&
    !isBroad

  const onlyEditSingle =
    /\bonly\s+edit\b/i.test(normalizedTask) &&
    targetFiles.length === 1 &&
    !isBroad

  const isMicroEdit =
    !isBroad &&
    (smallCss ||
      smallTsx ||
      onlyEditSingle ||
      (singleFile && hasMicroHint) ||
      (scoped.length === 1 && hasMicroHint))

  return {
    isMicroEdit,
    targetFiles,
    skipBroadPlanning: isMicroEdit,
    minimalPrompt: isMicroEdit,
  }
}

export function getMaxPromptTokensForProvider(
  provider: CloudTokenSaverProvider,
  settings: AppSettings,
  approveFullContext?: boolean
): number {
  const overrides = settings.cloudTokenCaps
  const caps = overrides?.[provider] ?? DEFAULT_CLOUD_TOKEN_CAPS[provider]
  if (approveFullContext || hasCloudFullContextApproval(settings)) {
    return caps.withApproval
  }
  return caps.default
}

export function stripTelemetryAndDebug(content: string): string {
  return content
    .replace(TELEMETRY_BLOCK_RE, '')
    .replace(DEBUG_LOG_BLOCK_RE, '')
    .trim()
}

export function stripPreviewDomUnlessNeeded(
  content: string,
  needsDomVerification: boolean
): string {
  if (needsDomVerification) return content
  return content.replace(PREVIEW_DOM_BLOCK_RE, '').trim()
}

/** Summarize long error / log blocks for cloud retries. */
export function summarizeErrorLogs(content: string, maxChars = 600): string {
  let out = content.replace(FULL_RUN_LOG_RE, '\n[prior run log omitted — see failure summary]\n')
  out = out.replace(STACK_TRACE_RE, '[stack trace truncated]\n')
  const lines = out.split('\n')
  const condensed: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) {
      if (condensed.length && condensed[condensed.length - 1] !== '') condensed.push('')
      continue
    }
    if (/^(info|debug|trace):/i.test(trimmed)) continue
    if (trimmed.length > 240) {
      condensed.push(`${trimmed.slice(0, 200)}…`)
      continue
    }
    condensed.push(line)
  }
  out = condensed.join('\n').trim()
  if (out.length <= maxChars) return out
  return `${out.slice(0, maxChars - 20)}\n…[error summary truncated]`
}

export function sanitizeMessageContentForCloud(
  content: string,
  opts?: Pick<CloudTokenSaverPrepareOptions, 'isRetry' | 'needsDomVerification'>
): string {
  let out = stripTelemetryAndDebug(content)
  out = stripPreviewDomUnlessNeeded(out, opts?.needsDomVerification === true)
  if (opts?.isRetry) {
    out = summarizeErrorLogs(out)
  }
  return out
}

/** Keep at most N distinct file paths' worth of repo evidence blocks. */
export function capRepoFilesInContent(content: string, maxFiles: number): string {
  if (maxFiles < 1) return content

  const fileHeaderRe =
    /(?:^|\n)(?:#{1,4}\s+)?(?:\*\*)?([\w./-]+\.(?:tsx?|jsx?|css|scss|json|html|md))(?:\*\*)?[^\n]*\n/gim

  const sections: { path: string; start: number }[] = []
  let m: RegExpExecArray | null
  while ((m = fileHeaderRe.exec(content)) !== null) {
    sections.push({ path: m[1], start: m.index })
  }

  if (sections.length <= maxFiles) return content

  const keepPaths = new Set<string>()
  const keptStarts = new Set<number>()

  for (const s of sections) {
    if (keepPaths.size >= maxFiles) break
    if (!keepPaths.has(s.path)) {
      keepPaths.add(s.path)
      keptStarts.add(s.start)
    }
  }

  let result = ''
  let lastEnd = 0
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i]
    const nextStart = sections[i + 1]?.start ?? content.length
    if (keptStarts.has(sec.start)) {
      result += content.slice(lastEnd, nextStart)
      lastEnd = nextStart
    } else if (i === 0 && sec.start > 0) {
      result += content.slice(0, sec.start)
      lastEnd = nextStart
    } else {
      result += `\n[repo context omitted: ${sec.path} — token saver cap]\n`
      lastEnd = nextStart
    }
  }
  if (lastEnd < content.length) result += content.slice(lastEnd)
  return result.trim() || content.slice(0, 4000)
}

export function estimateMessagesTokens(messages: ChatCompletionMessage[]): number {
  return messages.reduce((sum, m) => sum + estimateTokens(m.content), 0)
}

export function listFilesInMessages(messages: ChatCompletionMessage[]): string[] {
  const joined = messages.map((m) => m.content).join('\n')
  return extractLikelyTargetFiles(joined).slice(0, 12)
}

function trimMessagesToTokenCap(
  messages: ChatCompletionMessage[],
  maxTokens: number
): { messages: ChatCompletionMessage[]; trimmed: boolean } {
  let current = messages.map((m) => ({ ...m }))
  let tokens = estimateMessagesTokens(current)
  if (tokens <= maxTokens) return { messages: current, trimmed: false }

  let trimmed = true
  const userIdx = current.findIndex((m) => m.role === 'user')
  if (userIdx >= 0) {
    const user = current[userIdx]
    const convIdx = user.content.indexOf('Conversation:')
    if (convIdx >= 0) {
      const head = user.content.slice(0, convIdx + 'Conversation:'.length)
      const tail = user.content.slice(convIdx)
      const convMatch = tail.match(/Conversation:\s*([\s\S]*)/)
      if (convMatch) {
        const convBody = convMatch[1]
        const toolResults = convBody.split(/(?=\[(?:read_file|edit_file|grep|run_terminal) result\])/i)
        const kept =
          toolResults.length > 2
            ? toolResults.slice(-2).join('')
            : convBody.slice(-2500)
        current[userIdx] = {
          ...user,
          content: `${head}\n${kept}\n\n[older tool turns omitted — token saver]`,
        }
      }
    }
  }

  tokens = estimateMessagesTokens(current)
  if (tokens <= maxTokens) return { messages: current, trimmed }

  const systemIdx = current.findIndex((m) => m.role === 'system')
  if (systemIdx >= 0 && current[systemIdx].content.length > 4000) {
    current[systemIdx] = {
      ...current[systemIdx],
      content: `${current[systemIdx].content.slice(0, 3800)}\n…[system context truncated]`,
    }
    trimmed = true
  }

  return { messages: current, trimmed }
}

export function buildCloudContextReason(
  options: CloudTokenSaverPrepareOptions | undefined,
  micro: MicroEditRouting,
  files: string[]
): string {
  if (options?.isRetry) return 'Retry: failure summary + target file only'
  if (micro.isMicroEdit) {
    return `Micro-edit: ${files.join(', ') || 'scoped target'}`
  }
  if (options?.requestKind === 'plan') return 'Planning: capped indexed paths'
  if (options?.requestKind === 'tool_loop') return 'Tool loop: task + recent turns'
  return 'Cloud token saver: minimal repo context'
}

export function prepareCloudRequest(
  settings: AppSettings,
  messages: ChatCompletionMessage[],
  provider: CloudTokenSaverProvider,
  model: string,
  options?: CloudTokenSaverPrepareOptions
): CloudPrepareResult {
  const micro = detectMicroEditTask(options?.task ?? '', options?.targetFiles)
  const maxRepoFiles =
    options?.maxRepoFiles ??
    (options?.lightweightCloud ? 1 : micro.isMicroEdit ? 1 : 3)
  const maxTokens = getMaxPromptTokensForProvider(
    provider,
    settings,
    options?.approveFullContext
  )

  let sanitized: ChatCompletionMessage[] = messages.map((m) => ({
    ...m,
    content:
      m.role === 'system' || m.role === 'user'
        ? capRepoFilesInContent(
            sanitizeMessageContentForCloud(m.content, {
              isRetry: options?.isRetry,
              needsDomVerification: options?.needsDomVerification,
            }),
            maxRepoFiles
          )
        : sanitizeMessageContentForCloud(m.content, {
            isRetry: options?.isRetry,
            needsDomVerification: options?.needsDomVerification,
          }),
  }))

  if (options?.isRetry && micro.targetFiles.length) {
    const targetNote = `Retry target file(s): ${micro.targetFiles.join(', ')}`
    const userIdx = sanitized.findIndex((m) => m.role === 'user')
    if (userIdx >= 0) {
      sanitized[userIdx] = {
        ...sanitized[userIdx],
        content: `${targetNote}\n\n${sanitized[userIdx].content}`,
      }
    }
  }

  let fileSliceDiagnostics: FileSliceDiagnostics[] = []
  if (
    !options?.skipFileSlicing &&
    !options?.approveFullContext &&
    options?.task?.trim()
  ) {
    const sliced = applyFileSlicingToMessages(sanitized, options.task, {
      forceFull: options.approveFullContext,
    })
    sanitized = sliced.messages as ChatCompletionMessage[]
    fileSliceDiagnostics = sliced.diagnostics
  }

  const { messages: capped, trimmed } = trimMessagesToTokenCap(sanitized, maxTokens)
  sanitized = capped

  const sliceAgg = aggregateSliceReduction(fileSliceDiagnostics)
  const estimatedTokens = estimateMessagesTokens(sanitized)
  const filesIncluded = [
    ...new Set([...micro.targetFiles, ...listFilesInMessages(sanitized)]),
  ].slice(0, maxRepoFiles)

  const sliceNote =
    fileSliceDiagnostics.length > 0
      ? ` · sliced ${sliceAgg.reductionPercent}% (${sliceAgg.totalOriginal}→${sliceAgg.totalSliced} chars)`
      : ''

  const estimate: CloudPromptEstimate = {
    estimatedTokens,
    provider,
    model,
    contextReason: `${buildCloudContextReason(options, micro, filesIncluded)}${sliceNote}`,
    filesIncluded,
    trimmed,
    overCap: estimatedTokens > maxTokens,
    maxTokens,
    fileSlices: fileSliceDiagnostics.length ? fileSliceDiagnostics : undefined,
    sliceReductionPercent: fileSliceDiagnostics.length
      ? sliceAgg.reductionPercent
      : undefined,
  }

  const blocked =
    isCloudTokenSaverEnabled(settings) &&
    estimate.overCap &&
    !options?.approveFullContext &&
    !hasCloudFullContextApproval(settings)

  return { messages: sanitized, estimate, blocked }
}

/** Minimal plan for micro-edits — skips cloud planning call. */
export function buildMicroEditPlan(task: string, targetFiles: string[]): AgentPlan {
  const paths = targetFiles.length ? targetFiles : extractLikelyTargetFiles(task).slice(0, 1)
  const primary = paths[0] ?? 'src/App.tsx'
  const allPaths = paths.length ? paths : [primary]

  return {
    summary: `Micro-edit: ${task.slice(0, 120)}`,
    steps: [
      {
        order: 1,
        title: 'Read target file',
        description: `read_file ${primary}`,
        files: [primary],
      },
      {
        order: 2,
        title: 'Apply minimal edit',
        description: 'Use smallest safe edit_file change',
        files: allPaths,
      },
    ],
    filesLikelyChanged: allPaths.map((path) => ({
      path,
      reason: 'User-scoped micro-edit',
      risk: 'low' as const,
      newFile: false,
    })),
    risks: [],
    approvalQuestion: `Apply minimal edit to ${allPaths.join(', ')}?`,
  }
}

export function resolveCloudModelForEstimate(
  settings: AppSettings,
  provider: CloudTokenSaverProvider
): string {
  switch (provider) {
    case 'openrouter':
      return settings.openrouterModel ?? 'openrouter'
    case 'groq':
      return settings.groqModel ?? 'groq'
    case 'anthropic':
      return settings.anthropicModel ?? 'claude'
    default:
      return settings.geminiModel ?? 'gemini'
  }
}
