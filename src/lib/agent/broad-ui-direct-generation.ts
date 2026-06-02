import type { AppSettings, ProjectProfile } from '@/types'
import type { AgentPatch } from '@/types/agent'
import type { RunApprovalMode } from '@/types/agent-run'
import type { EditPolicy } from '@/lib/agent/edit-policy'
import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { validateAppEntryTsxFullContent } from '@/lib/agent/app-tsx-full-content'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import {
  validateAndRepairStylesheetContent,
  isStylesheetPath,
} from '@/lib/agent/css-post-edit'
import { resolveEditPolicy } from '@/lib/agent/edit-policy'
import { resolveFileEditPolicy } from '@/lib/agent/edit-policy-resolver'
import { stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'
import { executeAgentTool } from '@/lib/agent/tool-loop/execute-tool'
import {
  buildCalculatorRegenerationPromptBlock,
  calculatorAppTsxContractPromptBlock,
  calculatorIndexCssContractPromptBlock,
  isCalculatorUiObjective,
  formatCssLanguageLabelStrippedLog,
  normalizeCalculatorStylesheetContentDetailed,
  validateCalculatorAppTsx,
  validateCalculatorIndexCss,
} from '@/lib/agent/calculator-ui-contract'
import { validateCalculatorFileRepair } from '@/lib/agent/calculator-ui-regression'
import {
  formatEnhancementRoutingDiagnostic,
  isEnhancementIntent,
  isExistingCalculatorContractApp,
} from '@/lib/agent/enhancement-intent'
import { isCalculatorAppIntent } from '@/lib/agent/app-intent'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { formatBundleGenerationEnabledLog } from '@/lib/agent/greenfield-run-state'
import {
  formatGreenfieldGenerationFailure,
  formatGreenfieldGenerationFailureLog,
} from '@/lib/agent/generation-failure'
import { sortBroadUiGenerationOrder } from '@/lib/agent/broad-ui-path-order'
import { inferProductIntent } from '@/lib/agent/product-intent'
import {
  rewriteGreenfieldPathsForChildProject,
} from '@/lib/agent/greenfield-child-project'
import { resolveGreenfieldGenerationFilePaths } from '@/lib/agent/greenfield-generation-paths'
import { finalizeGreenfieldAppIntegration } from '@/lib/agent/app-tsx-assembly'
import {
  formatBroadUiProviderSelectionLocalOnlyLog,
  formatBroadUiSkippingCloudGenerationLog,
  isForceLocalGeneration,
  shouldPreferCloudForGreenfield,
} from '@/lib/agent/greenfield-run-policy'
import {
  CLOUD_GENERATION_FAILED_CODE,
  CLOUD_GENERATION_TIMEOUT_CODE,
  DEFAULT_CLOUD_DIRECT_GEN_TIMEOUT_MS,
  formatCloudFallbackLocalLog,
  formatCloudGenerationFailedDetail,
  formatCloudTimeoutLog,
  formatCloudTimeoutTimerStartedLog,
  invokeWithCloudFileTimeout,
  isCloudDirectGenTimeoutError,
} from '@/lib/agent/cloud-direct-gen-timeout'
import {
  DEFAULT_LOCAL_DIRECT_GEN_TIMEOUT_MS,
  formatLocalGenerationFailedDetail,
  formatLocalTimeoutLog,
  formatLocalTimeoutTimerStartedLog,
  invokeWithLocalFileTimeout,
  isLocalDirectGenTimeoutError,
  LOCAL_GENERATION_TIMEOUT_CODE,
} from '@/lib/agent/local-direct-gen-timeout'
import {
  classifyBroadUiProviderFailure,
  formatGenerationFailureReasonLog,
  OLLAMA_NOT_RUNNING_CODE,
} from '@/lib/agent/provider-failure-classification'
import {
  BroadUiFileProviderState,
  createBroadUiFileProviderState,
  formatCloudProviderDisabledForFileLog,
  formatIgnoringLateCloudResultLog,
  formatLocalFallbackAppliedLog,
  formatLocalFallbackResultLog,
  formatSkippingCloudRetryForFileLog,
} from '@/lib/agent/broad-ui-file-provider-state'
import {
  buildGenericDirectFileUserPrompt,
  buildGenericShortDirectFileUserPrompt,
} from '@/lib/agent/generic-product-prompt'
import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'
import { validateRunCreatedFullContent } from '@/lib/agent/run-created-component-edit'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { toRunApprovalMode } from '@/lib/agent/approval-mode'
import {
  formatCloudProviderSelectionLogLines,
  resolveCloudProviderList,
} from '@/lib/ai/cloud-provider-selection'

export {
  formatCloudProviderSelectionLogLines,
  resolveCloudProviderList,
} from '@/lib/ai/cloud-provider-selection'
export type { CloudProviderListResult } from '@/lib/ai/cloud-provider-selection'
import { resolveProviderForRequest } from '@/lib/ai/router'
import type { AIProviderId } from '@/lib/ai/types'
import type { ChatCompletionMessage, StreamOptions } from '@/lib/ai'
import { AgentWorkingMemory } from '@/lib/agent/repo-intelligence/working-memory'

export const FAILED_NO_FULL_CONTENT_REASON =
  'Model did not generate required file content for broad UI rebuild'

export const FAILED_NO_FULL_CONTENT_SUGGESTION =
  'Switch provider/model or retry. Local and cloud direct generation were attempted.'

export const PARTIAL_APPLIED_REASON =
  'Broad UI direct generation partially applied (not all files succeeded)'

/** Local regeneration attempts per calculator file before cloud fallback. */
export const CALCULATOR_DIRECT_GEN_MAX_ATTEMPTS = 3

export type DirectGenPromptVariant = 'full' | 'short' | 'regenerate'

export interface DirectGenAttemptLog {
  path: string
  provider: string
  model: string
  promptVariant: DirectGenPromptVariant | 'cloud'
  responseChars: number
  preview: string
  validation: 'passed' | 'failed' | 'skipped'
  validationErrors: string[]
  applied: boolean
  failureReason?: string
  emptyResponse?: boolean
  regenerationAttempt?: number
  rejectedFile?: boolean
  rejectionReasons?: string[]
  finalApplied?: boolean
}

export interface BroadUiPerFileLog {
  path: string
  rawFileChars: number
  validationPassed: boolean
  appliedFile: boolean
  providerUsed: string
  modelUsed: string
  failureReason?: string
  attemptLogs: DirectGenAttemptLog[]
}

export interface BroadUiDirectGenerationResult {
  ok: boolean
  partialApplied?: boolean
  partialAppliedReason?: string
  patches: AgentPatch[]
  appliedPaths: string[]
  steps: number
  fileLogs: BroadUiPerFileLog[]
  attemptLogs: DirectGenAttemptLog[]
  providersTried: string[]
  lastProviderUsed: string
  failureReason?: string
  /** Non-fatal notices (e.g. optional provider timeouts after core success). */
  warnings?: string[]
  broadUiDirectGeneration: true
}

export function shouldUseBroadUiDirectGenerationFirst(opts: {
  editPolicy: EditPolicy
  isErrorFix?: boolean
  isMicroEdit?: boolean
  objective?: string
  runStartedAsGreenfield?: boolean
}): boolean {
  if (opts.isErrorFix || opts.isMicroEdit) return false
  if (opts.runStartedAsGreenfield) {
    return opts.editPolicy.kind !== 'iterative_enhancement'
  }
  if (isEnhancementIntent(opts.objective, {
    runStartedAsGreenfield: opts.runStartedAsGreenfield,
  })) {
    return false
  }
  if (opts.editPolicy.kind === 'iterative_enhancement') return false
  return opts.editPolicy.kind === 'broad_rebuild'
}

export function broadUiRecoveryTargetPaths(
  allowedEditFiles: string[],
  alreadyApplied: Set<string>
): string[] {
  const order = ['src/App.tsx', 'src/index.css', 'src/app.css']
  const normAllowed = new Set(
    allowedEditFiles.map((p) => normalizeRepoPath(p)).filter(Boolean) as string[]
  )
  const out: string[] = []
  for (const candidate of order) {
    const norm = normalizeRepoPath(candidate)
    if (!norm || !normAllowed.has(norm) || alreadyApplied.has(norm)) continue
    if (!out.includes(norm)) out.push(norm)
  }
  for (const p of normAllowed) {
    if (alreadyApplied.has(p)) continue
    if (isMainAppEntryPath(p) || isStylesheetPath(p)) {
      if (!out.includes(p)) out.push(p)
    }
  }
  return out
}

export function requiredBroadUiDirectPaths(
  allowedEditFiles: string[],
  alreadyApplied: Set<string> = new Set()
): string[] {
  return broadUiRecoveryTargetPaths(allowedEditFiles, alreadyApplied)
}

export const BROAD_UI_DEFAULT_DIRECT_PATHS = ['src/App.tsx', 'src/index.css'] as const

export interface BroadUiDirectLogSink {
  onDiagnostic?: (message: string) => void
  onStream?: (type: 'status' | 'retry' | 'edit', message: string) => void
}

/** Emit to diagnostics callback and Live Run status stream. */
export function emitBroadUiDirectLog(
  sink: BroadUiDirectLogSink | undefined,
  message: string
): void {
  sink?.onDiagnostic?.(message)
  sink?.onStream?.('status', message)
}

export function formatDirectGenStartLog(
  path: string,
  provider: string,
  model: string
): string {
  return `[broad-ui-direct] start file=${path} provider=${provider} model=${model}`
}

export function formatDirectGenResultLog(opts: {
  path: string
  provider: string
  chars: number
  empty: boolean
  preview: string
}): string {
  const preview = opts.preview ? ` preview="${opts.preview}"` : ''
  return (
    `[broad-ui-direct] result file=${opts.path} provider=${opts.provider} ` +
    `chars=${opts.chars} empty=${opts.empty}${preview}`
  )
}

export function formatDirectGenValidationLog(
  path: string,
  passed: boolean,
  reason?: string
): string {
  const r = reason ? ` reason="${reason.replace(/"/g, "'")}"` : ''
  return `[broad-ui-direct] validation file=${path} passed=${passed}${r}`
}

export function formatDirectGenApplyLog(path: string, applied: boolean): string {
  return `[broad-ui-direct] apply file=${path} applied=${applied}`
}

/** Log resolved edit policy immediately before edit_file apply (broad UI direct gen). */
export function formatBroadUiPreApplyPolicyLog(
  path: string,
  resolution: ReturnType<typeof resolveFileEditPolicy>
): string {
  return (
    `[broad-ui-direct] pre_apply path=${path} ` +
    `selectedPolicy=${resolution.selectedPolicy} ` +
    `allowFullRewrite=${resolution.allowFullRewrite === true} ` +
    `broadUiRebuild=${resolution.broadUiRebuild === true} ` +
    `runCreatedFile=${resolution.runCreatedFile} ` +
    `isTargetedRepair=false`
  )
}

export function formatDirectGenProviderErrorLog(
  path: string,
  provider: string,
  error: string
): string {
  return `[broad-ui-direct] provider_error file=${path} provider=${provider} error="${error.replace(/"/g, "'")}"`
}

export function formatDirectGenCloudStartLog(path: string, provider: string): string {
  return `[broad-ui-direct] cloud_start file=${path} provider=${provider}`
}

export function formatDirectGenCloudResultLog(opts: {
  path: string
  provider: string
  chars: number
  error?: string
}): string {
  const err = opts.error ? ` error="${opts.error.replace(/"/g, "'")}"` : ''
  return (
    `[broad-ui-direct] cloud_result file=${opts.path} provider=${opts.provider} ` +
    `chars=${opts.chars}${err}`
  )
}

export function formatDirectGenInternalErrorLog(reason: string): string {
  return `[broad-ui-direct] internal_error reason="${reason.replace(/"/g, "'")}"`
}

export function resolveBroadUiDirectTargetPaths(opts: {
  allowedEditFiles: string[]
  targetPaths?: string[]
  alreadyApplied?: Set<string>
  planLikelyPaths?: string[]
  /** Generic scaffold: ordered multi-file direct generation. */
  productBlueprintPaths?: string[]
  excludedPaths?: string[]
  log?: BroadUiDirectLogSink
}): { paths: string[]; usedDefaults: boolean } {
  const alreadyApplied = opts.alreadyApplied ?? new Set<string>()
  const mergedAllowed = [
    ...new Set([...(opts.allowedEditFiles ?? []), ...(opts.planLikelyPaths ?? [])]),
  ]

  const blueprintFiltered =
    opts.productBlueprintPaths
      ?.map((p) => normalizeRepoPath(p))
      .filter((p): p is string => !!p && !alreadyApplied.has(p)) ?? []

  let paths =
    blueprintFiltered.length > 0
      ? sortBroadUiGenerationOrder(blueprintFiltered)
      : opts.targetPaths?.length
        ? opts.targetPaths
            .map((p) => normalizeRepoPath(p))
            .filter((p): p is string => !!p && !alreadyApplied.has(p))
        : requiredBroadUiDirectPaths(mergedAllowed, alreadyApplied)

  if (opts.excludedPaths?.length) {
    const ex = new Set(
      opts.excludedPaths.map((p) => normalizeRepoPath(p)).filter(Boolean) as string[]
    )
    paths = paths.filter((p) => {
      const n = normalizeRepoPath(p)
      return n ? !ex.has(n) : true
    })
  }

  if (opts.allowedEditFiles.length > 0) {
    const allow = new Set(
      opts.allowedEditFiles.map((p) => normalizeRepoPath(p)).filter(Boolean) as string[]
    )
    if (allow.size > 0) {
      paths = paths.filter((p) => {
        const n = normalizeRepoPath(p)
        return n ? allow.has(n) : false
      })
    }
  }

  if (paths.length === 0) {
    const defaults = BROAD_UI_DEFAULT_DIRECT_PATHS.map((p) => normalizeRepoPath(p)).filter(
      (p): p is string => !!p && !alreadyApplied.has(p)
    )
    if (defaults.length) {
      emitBroadUiDirectLog(
        opts.log,
        `[broad-ui-direct] paths_resolved count=0 using_defaults=${defaults.join(',')}`
      )
      return { paths: defaults, usedDefaults: true }
    }
  }

  emitBroadUiDirectLog(
    opts.log,
    `[broad-ui-direct] paths_resolved count=${paths.length} paths=${paths.join(',') || 'none'}`
  )
  return { paths, usedDefaults: false }
}

export function broadUiDirectPathsSatisfied(
  required: string[],
  applied: string[]
): boolean {
  const appliedSet = new Set(applied.map((p) => normalizeRepoPath(p)).filter(Boolean))
  return required.every((p) => {
    const norm = normalizeRepoPath(p)
    return norm ? appliedSet.has(norm) : false
  })
}

export function buildDirectFileUserPrompt(
  path: string,
  objective: string,
  opts?: {
    validationErrors?: string[]
    regenerationAttempt?: number
    existingComponentPaths?: string[]
    contractBlock?: string
  }
): string {
  const norm = normalizeRepoPath(path) || path
  const regenBlock = buildCalculatorRegenerationPromptBlock(norm, opts?.validationErrors ?? [])
  const attemptNote =
    opts?.regenerationAttempt && opts.regenerationAttempt > 1
      ? `Regeneration attempt ${opts.regenerationAttempt} of ${CALCULATOR_DIRECT_GEN_MAX_ATTEMPTS}.`
      : ''

  if (isMainAppEntryPath(norm)) {
    if (!isCalculatorAppIntent(objective)) {
      return buildGenericDirectFileUserPrompt(norm, objective, inferProductIntent(objective), {
        validationErrors: opts?.validationErrors,
        existingComponentPaths: opts?.existingComponentPaths,
        objective,
        contractBlock: opts?.contractBlock,
      })
    }
    const calcBlock = ['', calculatorAppTsxContractPromptBlock(), '']
    return [
      'Return only the complete contents of src/App.tsx.',
      'No JSON. No markdown. No code fences. No explanation.',
      'Must include export default function App() and a valid return (...).',
      'Implement the full calculator UI described in the task.',
      ...calcBlock,
      opts?.contractBlock ?? '',
      attemptNote,
      regenBlock,
      `Task: ${objective}`,
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (isStylesheetPath(norm)) {
    if (!isCalculatorAppIntent(objective)) {
      return buildGenericDirectFileUserPrompt(norm, objective, inferProductIntent(objective), {
        validationErrors: opts?.validationErrors,
        existingComponentPaths: opts?.existingComponentPaths,
        objective,
        contractBlock: opts?.contractBlock,
      })
    }
    const calcBlock = ['', calculatorIndexCssContractPromptBlock(), '']
    return [
      'Return only the complete contents of src/index.css.',
      'No JSON. No markdown. No code fences. No explanation.',
      'Raw CSS only — never prefix output with the word "css".',
      ...calcBlock,
      opts?.contractBlock ?? '',
      attemptNote,
      regenBlock,
      `Task: ${objective}`,
    ]
      .filter(Boolean)
      .join('\n')
  }
  return [
    `Return only the complete file content for ${norm}. No JSON. No markdown.`,
    opts?.contractBlock ?? '',
    `Task: ${objective}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function formatCalculatorGenDiagnostic(opts: {
  rejectedFile: string
  rejectionReasons: string[]
  regenerationAttempt: number
  provider: string
  finalApplied: boolean
}): string {
  const reasons = opts.rejectionReasons.join('; ').replace(/"/g, "'")
  return (
    `[broad-ui-direct] rejectedFile=${opts.rejectedFile} ` +
    `regenerationAttempt=${opts.regenerationAttempt} ` +
    `provider=${opts.provider} ` +
    `finalApplied=${opts.finalApplied} ` +
    `rejectionReasons="${reasons}"`
  )
}

export function buildShortDirectFileUserPrompt(path: string, objective?: string): string {
  const norm = normalizeRepoPath(path) || path
  const task = objective ?? ''
  if (!isCalculatorAppIntent(task)) {
    return buildGenericShortDirectFileUserPrompt(norm, inferProductIntent(task))
  }
  if (isMainAppEntryPath(norm)) {
    return [
      'Write complete React TypeScript App.tsx for a calculator.',
      'Use classNames: calc-shell, calc-display, calc-grid, calc-btn (see contract).',
      'Return code only.',
    ].join(' ')
  }
  if (isStylesheetPath(norm)) {
    return [
      'Write complete CSS for a centered dark calculator.',
      'html, body, #root { min-height: 100vh; }',
      '#root { display: flex; align-items: center; justify-content: center; }',
      'Use .calc-shell, .calc-display, .calc-grid { display: grid }, .calc-btn, @media.',
      'Return CSS only.',
    ].join(' ')
  }
  return `Write the complete file ${norm}. Return code only.`
}

export function normalizeDirectFileRaw(raw: string): string {
  let content = stripMarkdownFences(raw.trim())
  const fence = content.match(/^```(?:tsx|jsx|typescript|css)?\s*\n?([\s\S]*?)\n?```$/i)
  if (fence) content = fence[1].trim()
  return content
}

export function previewDirectGenResponse(raw: string, maxLen = 300): string {
  const oneLine = raw.replace(/\s+/g, ' ').trim()
  if (oneLine.length <= maxLen) return oneLine
  return `${oneLine.slice(0, maxLen)}…`
}

export function resolveDirectGenModelName(
  settings: AppSettings,
  providerId: AIProviderId
): string {
  switch (providerId) {
    case 'gemini':
      return settings.geminiModel?.trim() || 'gemini-default'
    case 'groq':
      return settings.groqModel?.trim() || 'groq-default'
    case 'anthropic':
      return (
        settings.anthropicCustomModelId?.trim() ||
        settings.anthropicModel?.trim() ||
        'anthropic-default'
      )
    case 'openrouter':
      return settings.openrouterModel?.trim() || 'openrouter-default'
    default:
      return settings.model?.trim() || 'ollama-default'
  }
}

export function buildDirectGenStreamOptions(
  useCloud: boolean,
  providerId?: AIProviderId
): StreamOptions {
  return {
    mode: 'ask-repo',
    temperature: 0.2,
    numPredict: 8192,
    requestKind: 'full_regeneration',
    broadRebuild: true,
    forceCloud: useCloud === true,
    preferredCloud:
      useCloud && providerId && providerId !== 'ollama' ? providerId : undefined,
    localFailureCount: useCloud ? 2 : 0,
  }
}

export function resolveDirectGenProviderModel(
  settings: AppSettings,
  useCloud: boolean,
  preferredCloud?: AIProviderId
): { providerId: AIProviderId; model: string } {
  const streamOpts = buildDirectGenStreamOptions(useCloud, preferredCloud)
  const { resolution } = resolveProviderForRequest(settings, streamOpts)
  const providerId =
    useCloud && preferredCloud && preferredCloud !== 'ollama'
      ? preferredCloud
      : resolution.providerId
  return {
    providerId,
    model: resolveDirectGenModelName(settings, providerId),
  }
}

export function formatDirectGenAttemptLine(log: DirectGenAttemptLog): string {
  const parts = [
    `[broad-ui-direct] file=${log.path}`,
    `provider=${log.provider}`,
    `model=${log.model}`,
    `prompt=${log.promptVariant}`,
    `chars=${log.responseChars}`,
    `validation=${log.validation}`,
    `applied=${log.applied}`,
  ]
  if (log.emptyResponse) parts.push('empty_response=true')
  if (log.preview) parts.push(`preview="${log.preview}"`)
  if (log.validationErrors.length) {
    parts.push(`reason=${log.validationErrors[0]}`)
  } else if (log.failureReason) {
    parts.push(`reason=${log.failureReason}`)
  }
  return parts.join(' ')
}

export function listCloudProviders(settings: AppSettings): AIProviderId[] {
  return resolveCloudProviderList(settings).providers
}

export type RawFileFetchOutcome =
  | {
      kind: 'ok'
      raw: string
      providerUsed: AIProviderId
      model: string
      responseChars: number
      preview: string
    }
  | { kind: 'empty'; providerUsed: AIProviderId; model: string }
  | { kind: 'error'; error: string; providerUsed: AIProviderId; model: string }

function isCloudFetchSuperseded(
  fileProviderState: BroadUiFileProviderState | undefined,
  path: string,
  providerId: AIProviderId,
  useCloud: boolean
): boolean {
  return useCloud && fileProviderState?.shouldSkipCloudAttempt(path, providerId) === true
}

export async function fetchRawFileContent(opts: {
  settings: AppSettings
  path: string
  objective: string
  promptVariant?: DirectGenPromptVariant
  providerId?: AIProviderId
  useCloud?: boolean
  cloudTimeoutMs?: number
  localTimeoutMs?: number
  log?: BroadUiDirectLogSink
  validationErrors?: string[]
  regenerationAttempt?: number
  fileProviderState?: BroadUiFileProviderState
}): Promise<RawFileFetchOutcome> {
  const promptVariant = opts.promptVariant ?? 'full'
  const useCloud = opts.useCloud === true
  const { providerId, model } = resolveDirectGenProviderModel(
    opts.settings,
    useCloud,
    opts.providerId
  )

  if (isCloudFetchSuperseded(opts.fileProviderState, opts.path, providerId, useCloud)) {
    if (opts.fileProviderState?.isProviderDisabledForFile(opts.path, providerId)) {
      emitBroadUiDirectLog(
        opts.log,
        formatCloudProviderDisabledForFileLog(opts.path, providerId)
      )
      emitBroadUiDirectLog(
        opts.log,
        formatSkippingCloudRetryForFileLog(opts.path, 'previous_timeout')
      )
    } else if (opts.fileProviderState?.isLocalFallbackActive(opts.path)) {
      emitBroadUiDirectLog(
        opts.log,
        formatSkippingCloudRetryForFileLog(opts.path, 'local_fallback_active')
      )
    }
    return {
      kind: 'error',
      error: CLOUD_GENERATION_TIMEOUT_CODE,
      providerUsed: providerId,
      model,
    }
  }

  emitBroadUiDirectLog(opts.log, formatDirectGenStartLog(opts.path, providerId, model))

  const cloudTimeoutMs = opts.cloudTimeoutMs ?? DEFAULT_CLOUD_DIRECT_GEN_TIMEOUT_MS
  const localTimeoutMs = opts.localTimeoutMs ?? DEFAULT_LOCAL_DIRECT_GEN_TIMEOUT_MS
  if (useCloud) {
    emitBroadUiDirectLog(
      opts.log,
      formatCloudTimeoutTimerStartedLog(opts.path, providerId, cloudTimeoutMs)
    )
  } else {
    emitBroadUiDirectLog(
      opts.log,
      formatLocalTimeoutTimerStartedLog(opts.path, providerId, localTimeoutMs)
    )
  }

  const userPrompt =
    promptVariant === 'short'
      ? buildShortDirectFileUserPrompt(opts.path, opts.objective)
      : buildDirectFileUserPrompt(opts.path, opts.objective, {
          validationErrors: opts.validationErrors,
          regenerationAttempt: opts.regenerationAttempt,
        })

  const messages: ChatCompletionMessage[] = [
    {
      role: 'system',
      content:
        'You output complete source files only. No JSON wrappers, no markdown fences, no commentary.',
    },
    { role: 'user', content: userPrompt },
  ]

  const cloudAbortSignal = useCloud
    ? opts.fileProviderState?.beginCloudAttempt(opts.path)
    : undefined

  try {
    const raw = useCloud
      ? await invokeWithCloudFileTimeout(
          ({ signal }) =>
            completeChatForAgent(
              opts.settings,
              messages,
              buildDirectGenStreamOptions(useCloud, providerId, { signal })
            ),
          {
            path: opts.path,
            provider: providerId,
            timeoutMs: cloudTimeoutMs,
            externalAbort: cloudAbortSignal,
            onTimeout: (elapsedMs) => {
              emitBroadUiDirectLog(
                opts.log,
                formatCloudTimeoutLog(opts.path, providerId, elapsedMs)
              )
              opts.fileProviderState?.markProviderTimedOut(opts.path, providerId)
            },
          }
        )
      : await invokeWithLocalFileTimeout(
          ({ signal }) =>
            completeChatForAgent(
              opts.settings,
              messages,
              buildDirectGenStreamOptions(useCloud, providerId, { signal })
            ),
          {
            path: opts.path,
            provider: providerId,
            timeoutMs: localTimeoutMs,
            onTimeout: (elapsedMs) => {
              emitBroadUiDirectLog(
                opts.log,
                formatLocalTimeoutLog(opts.path, providerId, elapsedMs)
              )
            },
          }
        )

    if (isCloudFetchSuperseded(opts.fileProviderState, opts.path, providerId, useCloud)) {
      emitBroadUiDirectLog(
        opts.log,
        formatIgnoringLateCloudResultLog(opts.path, providerId)
      )
      return {
        kind: 'error',
        error: CLOUD_GENERATION_TIMEOUT_CODE,
        providerUsed: providerId,
        model,
      }
    }

    if (!raw?.trim()) {
      emitBroadUiDirectLog(
        opts.log,
        formatDirectGenResultLog({
          path: opts.path,
          provider: providerId,
          chars: 0,
          empty: true,
          preview: '',
        })
      )
      return { kind: 'empty', providerUsed: providerId, model }
    }
    const normalized = normalizeDirectFileRaw(raw)
    const preview = previewDirectGenResponse(normalized)
    emitBroadUiDirectLog(
      opts.log,
      formatDirectGenResultLog({
        path: opts.path,
        provider: providerId,
        chars: normalized.length,
        empty: false,
        preview,
      })
    )
    return {
      kind: 'ok',
      raw: normalized,
      providerUsed: providerId,
      model,
      responseChars: normalized.length,
      preview,
    }
  } catch (e) {
    if (isCloudFetchSuperseded(opts.fileProviderState, opts.path, providerId, useCloud)) {
      emitBroadUiDirectLog(
        opts.log,
        formatIgnoringLateCloudResultLog(opts.path, providerId)
      )
      return {
        kind: 'error',
        error: CLOUD_GENERATION_TIMEOUT_CODE,
        providerUsed: providerId,
        model,
      }
    }

    const classified = classifyBroadUiProviderFailure(e, useCloud)
    const msg = classified.reason
    if (msg === OLLAMA_NOT_RUNNING_CODE) {
      emitBroadUiDirectLog(opts.log, formatGenerationFailureReasonLog(msg))
    }
    const cloudTimedOut = isCloudDirectGenTimeoutError(e)
    const localTimedOut = isLocalDirectGenTimeoutError(e)
    if (cloudTimedOut) {
      opts.fileProviderState?.markProviderTimedOut(opts.path, providerId)
    }
    emitBroadUiDirectLog(
      opts.log,
      formatDirectGenProviderErrorLog(opts.path, providerId, msg)
    )
    if (cloudTimedOut && e instanceof Error && 'elapsedMs' in e) {
      emitBroadUiDirectLog(
        opts.log,
        formatCloudGenerationFailedDetail({
          path: opts.path,
          provider: providerId,
          reason: msg,
          elapsedMs: (e as { elapsedMs: number }).elapsedMs,
        })
      )
    }
    if (localTimedOut && e instanceof Error && 'elapsedMs' in e) {
      emitBroadUiDirectLog(
        opts.log,
        formatLocalGenerationFailedDetail({
          path: opts.path,
          provider: providerId,
          model,
          reason: msg,
          elapsedMs: (e as { elapsedMs: number }).elapsedMs,
        })
      )
    }
    emitBroadUiDirectLog(
      opts.log,
      formatDirectGenResultLog({
        path: opts.path,
        provider: providerId,
        chars: 0,
        empty: true,
        preview: '',
      })
    )
    return { kind: 'error', error: msg, providerUsed: providerId, model }
  }
}

export function validateRawFileContent(
  path: string,
  raw: string,
  objective: string,
  before?: string
): { ok: boolean; content: string; errors: string[]; cssLanguageLabelStripped?: boolean } {
  if (
    isEnhancementIntent(objective) &&
    isMainAppEntryPath(path) &&
    isExistingCalculatorContractApp(before)
  ) {
    return {
      ok: false,
      content: raw,
      errors: [
        'Iterative enhancement: existing App.tsx with calculator contract must not be replaced via full-file generation — use surgical find+replace',
      ],
    }
  }
  if (isMainAppEntryPath(path)) {
    const v = validateAppEntryTsxFullContent(path, raw)
    if (!v.ok) return { ok: false, content: v.content, errors: v.errors }
    if (isCalculatorUiObjective(objective)) {
      const contract = validateCalculatorAppTsx(v.content, { rawContent: raw })
      if (!contract.ok) {
        return { ok: false, content: v.content, errors: contract.errors }
      }
      const repair = validateCalculatorFileRepair({
        path,
        before: before ?? '',
        after: v.content,
        objective,
      })
      if (!repair.ok) {
        return { ok: false, content: v.content, errors: repair.errors }
      }
    }
    return { ok: true, content: v.content, errors: [] }
  }
  if (isStylesheetPath(path)) {
    const prep = validateAndRepairStylesheetContent(raw)
    if (!prep.ok) {
      return {
        ok: false,
        content: prep.content,
        errors: prep.issues.map((i) => i.message),
      }
    }
    if (isCalculatorUiObjective(objective)) {
      const cssRaw = prep.content
      const cssNormResult = normalizeCalculatorStylesheetContentDetailed(cssRaw)
      const cssNorm = cssNormResult.content
      const contract = validateCalculatorIndexCss(cssNorm)
      if (!contract.ok) {
        return { ok: false, content: cssNorm, errors: contract.errors }
      }
      const repair = validateCalculatorFileRepair({
        path,
        before: before ?? '',
        after: cssNorm,
        objective,
      })
      if (!repair.ok) {
        return { ok: false, content: cssNorm, errors: repair.errors }
      }
      return {
        ok: true,
        content: cssNorm,
        errors: [],
        cssLanguageLabelStripped: cssNormResult.cssLanguageLabelStripped,
      }
    }
    return { ok: true, content: prep.content, errors: [] }
  }
  const norm = normalizeRepoPath(path) || path
  if (/\.(tsx|jsx)$/i.test(norm) && !isMainAppEntryPath(path)) {
    if (!raw.trim()) {
      return { ok: false, content: raw, errors: ['empty file content'] }
    }
    const componentCheck = validateRunCreatedFullContent(norm, raw)
    if (!componentCheck.ok) {
      return { ok: false, content: componentCheck.content, errors: componentCheck.errors }
    }
    return { ok: true, content: componentCheck.content, errors: [] }
  }
  return raw.trim().length > 0
    ? { ok: true, content: raw, errors: [] }
    : { ok: false, content: raw, errors: ['empty file content'] }
}

export function formatBroadUiDirectGenLogLine(log: BroadUiPerFileLog): string {
  const applied = log.appliedFile ? log.path : 'none'
  const base =
    `[broad-ui-direct] broadUiDirectGeneration=true ` +
    `generatingRawFile=${log.path} rawFileChars=${log.rawFileChars} ` +
    `validationPassed=${log.validationPassed} appliedFile=${applied} ` +
    `providerUsed=${log.providerUsed} model=${log.modelUsed}`
  return log.failureReason ? `${base} failureReason=${log.failureReason}` : base
}

async function tryFetchWithEmptyRetry(opts: {
  settings: AppSettings
  path: string
  objective: string
  useCloud: boolean
  cloudProvider?: AIProviderId
  cloudTimeoutMs?: number
  log?: BroadUiDirectLogSink
  fileProviderState?: BroadUiFileProviderState
}): Promise<
  | { raw: string; provider: AIProviderId; model: string; attempts: DirectGenAttemptLog[] }
  | { attempts: DirectGenAttemptLog[]; lastError: string }
> {
  const attempts: DirectGenAttemptLog[] = []
  /** Cloud: one attempt per file; local may retry with short prompt. */
  const variants: DirectGenPromptVariant[] = opts.useCloud ? ['full'] : ['full', 'short']

  for (const variant of variants) {
    const fetched = await fetchRawFileContent({
      settings: opts.settings,
      path: opts.path,
      objective: opts.objective,
      promptVariant: variant,
      useCloud: opts.useCloud,
      providerId: opts.cloudProvider,
      cloudTimeoutMs: opts.cloudTimeoutMs,
      localTimeoutMs: opts.localTimeoutMs,
      log: opts.log,
      fileProviderState: opts.fileProviderState,
    })

    if (fetched.kind === 'empty') {
      const emptyLog: DirectGenAttemptLog = {
        path: opts.path,
        provider: fetched.providerUsed,
        model: fetched.model,
        promptVariant: opts.useCloud ? 'cloud' : variant,
        responseChars: 0,
        preview: '',
        validation: 'skipped',
        validationErrors: [],
        applied: false,
        emptyResponse: true,
        failureReason: 'empty_response',
      }
      attempts.push(emptyLog)
      emitBroadUiDirectLog(
        opts.log,
        `[broad-ui-direct] file=${opts.path} provider=${fetched.providerUsed} empty_response=true`
      )
      continue
    }

    if (fetched.kind === 'error') {
      const errLog: DirectGenAttemptLog = {
        path: opts.path,
        provider: fetched.providerUsed,
        model: fetched.model,
        promptVariant: opts.useCloud ? 'cloud' : variant,
        responseChars: 0,
        preview: '',
        validation: 'skipped',
        validationErrors: [],
        applied: false,
        failureReason: fetched.error,
      }
      attempts.push(errLog)
      if (
        opts.useCloud &&
        (fetched.error === CLOUD_GENERATION_TIMEOUT_CODE ||
          opts.fileProviderState?.isProviderDisabledForFile(
            opts.path,
            fetched.providerUsed
          ))
      ) {
        return {
          attempts,
          lastError: fetched.error,
        }
      }
      if (
        !opts.useCloud &&
        (fetched.error === LOCAL_GENERATION_TIMEOUT_CODE ||
          fetched.error === OLLAMA_NOT_RUNNING_CODE)
      ) {
        return {
          attempts,
          lastError: fetched.error,
        }
      }
      continue
    }

    attempts.push({
      path: opts.path,
      provider: fetched.providerUsed,
      model: fetched.model,
      promptVariant: opts.useCloud ? 'cloud' : variant,
      responseChars: fetched.responseChars,
      preview: fetched.preview,
      validation: 'skipped',
      validationErrors: [],
      applied: false,
    })

    return {
      raw: fetched.raw,
      provider: fetched.providerUsed,
      model: fetched.model,
      attempts,
    }
  }

  const last = attempts[attempts.length - 1]
  return {
    attempts,
    lastError: last?.failureReason ?? 'empty_response',
  }
}

export interface RunBroadUiDirectFileGenerationOpts {
  project: ProjectProfile
  settings: AppSettings
  sessionId: string
  objective: string
  allowedEditFiles: string[]
  /** Generic scaffold multi-file generation order. */
  productBlueprintPaths?: string[]
  /** LLM/heuristic greenfield plan from run-engine (bundle uses same plan). */
  greenfieldPlan?: import('@/lib/agent/greenfield-planner').GreenfieldAppPlan
  scaffoldMode?: boolean
  /** Plan checklist paths merged when scoped allowlist is empty. */
  planLikelyPaths?: string[]
  alreadyApplied?: Set<string>
  approvalMode: RunApprovalMode
  workingMemory?: AgentWorkingMemory
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: Iterable<string>
  allowDiskApply: boolean
  targetPaths?: string[]
  onStream?: (type: 'status' | 'retry' | 'edit', message: string) => void
  onDiagnostic?: (message: string) => void
  /** Per-file cloud timeout (default 45s). */
  cloudTimeoutMs?: number
  /** Per-file local Ollama timeout (default 90s). */
  localTimeoutMs?: number
  /** Linked workspace root (for greenfield child project routing). */
  repoPath?: string
  /** npm/build/preview cwd when generating under projects/<slug>. */
  greenfieldChildProjectCwd?: string | null
  /** When true, use legacy per-file generation (tests). */
  preferSequentialFileGeneration?: boolean
  runStartedAsGreenfield?: boolean
}

/**
 * Primary broad UI path: generate product files (utils/components/App/CSS) sequentially.
 */
export async function runBroadUiDirectFileGeneration(
  opts: RunBroadUiDirectFileGenerationOpts
): Promise<BroadUiDirectGenerationResult> {
  const alreadyApplied = opts.alreadyApplied ?? new Set<string>()
  const logSink: BroadUiDirectLogSink = {
    onDiagnostic: opts.onDiagnostic,
    onStream: opts.onStream,
  }

  const fileLogs: BroadUiPerFileLog[] = []
  const attemptLogs: DirectGenAttemptLog[] = []
  const providersTried: string[] = []
  let lastProviderUsed = 'ollama'
  const patches: AgentPatch[] = []
  const appliedPaths: string[] = []
  let steps = 0
  let fileAttemptsStarted = 0

  const editPolicy = resolveEditPolicy({
    objective: opts.objective,
    runStartedAsGreenfield: opts.runStartedAsGreenfield,
  })
  if (
    isEnhancementIntent(opts.objective, {
      runStartedAsGreenfield: opts.runStartedAsGreenfield,
    }) ||
    editPolicy.kind === 'iterative_enhancement'
  ) {
    emitBroadUiDirectLog(
      logSink,
      formatEnhancementRoutingDiagnostic({
        enhancementIntent: true,
        broadUiDirectGeneration: false,
      })
    )
    return {
      ok: false,
      patches: [],
      appliedPaths: [],
      steps: 0,
      fileLogs: [],
      attemptLogs: [],
      providersTried: [],
      lastProviderUsed: 'none',
      broadUiDirectGeneration: false,
      failureReason: 'enhancement_intent_skips_broad_ui_direct_generation',
    }
  }

  const mode = toRunApprovalMode(opts.approvalMode)
  const forceLocal = isForceLocalGeneration(opts.settings)
  const cloudSelection = resolveCloudProviderList(opts.settings)
  const cloudProviders = cloudSelection.providers
  const cloudFallbackEnabled = cloudProviders.length > 0

  emitBroadUiDirectLog(logSink, '[broad-ui-direct] broadUiDirectGeneration=true phase=primary')
  if (forceLocal) {
    emitBroadUiDirectLog(logSink, formatBroadUiProviderSelectionLocalOnlyLog())
    emitBroadUiDirectLog(logSink, formatBroadUiSkippingCloudGenerationLog())
  }
  for (const line of formatCloudProviderSelectionLogLines(cloudSelection)) {
    emitBroadUiDirectLog(logSink, `[broad-ui-direct] ${line}`)
  }
  emitBroadUiDirectLog(
    logSink,
    `[broad-ui-direct] cloudFallbackEnabled=${cloudFallbackEnabled}`
  )

  const preferCloudFirst =
    !forceLocal &&
    Boolean(opts.scaffoldMode) &&
    shouldPreferCloudForGreenfield(opts.settings, true)
  const cloudTimeoutMs = opts.cloudTimeoutMs ?? DEFAULT_CLOUD_DIRECT_GEN_TIMEOUT_MS
  const localTimeoutMs = opts.localTimeoutMs ?? DEFAULT_LOCAL_DIRECT_GEN_TIMEOUT_MS
  const fileProviderState = createBroadUiFileProviderState()
  const generatedContentsByPath = new Map<string, string>()

  const blueprintPathsForResolve = resolveGreenfieldGenerationFilePaths({
    greenfieldPlan: opts.greenfieldPlan,
    productBlueprintPaths: opts.productBlueprintPaths,
    objective: opts.objective,
  })

  const existingComponentPaths =
    opts.existingProjectPaths?.filter((p) => /\/components\//i.test(p)) ?? []

  const { paths: resolvedPaths } = resolveBroadUiDirectTargetPaths({
    allowedEditFiles: opts.allowedEditFiles,
    targetPaths: opts.targetPaths,
    alreadyApplied,
    planLikelyPaths: opts.planLikelyPaths,
    productBlueprintPaths: blueprintPathsForResolve,
    excludedPaths: opts.excludedPaths,
    log: logSink,
  })
  const paths = rewriteGreenfieldPathsForChildProject(
    resolvedPaths,
    opts.repoPath ?? '',
    opts.objective
  )

  if (!paths.length) {
    emitBroadUiDirectLog(
      logSink,
      formatDirectGenInternalErrorLog('no target paths after resolution (catalog/scope empty)')
    )
    return {
      ok: false,
      patches: [],
      appliedPaths: [],
      steps: 0,
      fileLogs: [],
      attemptLogs: [],
      providersTried: ['ollama'],
      lastProviderUsed: 'ollama',
      broadUiDirectGeneration: true,
      failureReason: `${FAILED_NO_FULL_CONTENT_REASON}. No target files to generate.`,
    }
  }

  const { shouldUseMultiFileBundleGeneration, runBroadUiMultiFileBundleGeneration } =
    await import('@/lib/agent/broad-ui-bundle-generation')
  if (
    !opts.preferSequentialFileGeneration &&
    shouldUseMultiFileBundleGeneration({
      objective: opts.objective,
      scaffoldMode: opts.scaffoldMode,
      pathCount: paths.length,
      preferSequential: opts.preferSequentialFileGeneration,
    })
  ) {
    emitBroadUiDirectLog(logSink, '[broad-ui-direct] routing=bundle')
    emitBroadUiDirectLog(logSink, formatBundleGenerationEnabledLog(paths.length))
    return runBroadUiMultiFileBundleGeneration({
      ...opts,
      productBlueprintPaths: opts.productBlueprintPaths ?? paths,
    })
  }

  const editPolicyForApply = editPolicy

  async function applyValidatedFile(
    path: string,
    content: string
  ): Promise<{ applied: boolean; failureReason?: string; patch?: AgentPatch }> {
    steps += 1
    let policyResolution: ReturnType<typeof resolveFileEditPolicy>
    try {
      policyResolution = resolveFileEditPolicy({
        path,
        runCreatedFiles: opts.runCreatedFiles,
        runCreatedFilePaths: opts.runCreatedFilePaths,
        objective: opts.objective,
        beforeContent: content,
        isTargetedRepair: false,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const reason = `edit_policy_resolution_failed: ${msg}`
      emitBroadUiDirectLog(logSink, formatDirectGenInternalErrorLog(reason))
      return { applied: false, failureReason: reason }
    }

    emitBroadUiDirectLog(
      logSink,
      formatBroadUiPreApplyPolicyLog(path, policyResolution)
    )

    let result: Awaited<ReturnType<typeof executeAgentTool>>
    try {
      result = await executeAgentTool({
        tool: 'edit_file',
        args: {
          path,
          fullContent: content,
          allowFullRewrite: true,
          summary: 'Broad UI direct file generation',
          broadUiDirectGeneration: true,
        },
        project: opts.project,
        sessionId: opts.sessionId,
        approvalMode: mode,
        autoApplyEdits: opts.allowDiskApply,
        workingMemory: opts.workingMemory,
        objective: opts.objective,
        editPolicy: editPolicyForApply,
        settings: opts.settings,
        runCreatedFiles: opts.runCreatedFiles,
        runCreatedFilePaths: opts.runCreatedFilePaths
          ? [...opts.runCreatedFilePaths]
          : undefined,
        onHydrationLog: (m) => emitBroadUiDirectLog(logSink, m),
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const reason = `edit_apply_exception: ${msg}`
      emitBroadUiDirectLog(logSink, formatDirectGenInternalErrorLog(reason))
      return { applied: false, failureReason: reason }
    }

    if (result.ok && result.patch) {
      if (result.applied) {
        patches.push(result.patch)
        appliedPaths.push(path)
        const normStored = normalizeRepoPath(path) || path
        generatedContentsByPath.set(normStored, content)
        opts.onStream?.('edit', `Applied ${path} from direct file generation`)
        return { applied: true, patch: result.patch }
      }
      return { applied: false, failureReason: 'patch not applied to disk' }
    }
    return {
      applied: false,
      failureReason: result.ok ? 'patch not applied to disk' : result.output.slice(0, 200),
    }
  }

  async function processPath(path: string, useCloud: boolean, cloudId?: AIProviderId): Promise<void> {
    if (appliedPaths.includes(path)) return

    fileAttemptsStarted += 1
    if (useCloud && cloudId) {
      emitBroadUiDirectLog(logSink, formatDirectGenCloudStartLog(path, cloudId))
    }

    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-direct] end_start file=${path} phase=${useCloud ? 'cloud' : 'local'}`
    )

    const normPath = normalizeRepoPath(path) || path
    const useCalculatorRegen =
      isCalculatorUiObjective(opts.objective) &&
      (isMainAppEntryPath(normPath) || isStylesheetPath(normPath))

    if (useCalculatorRegen) {
      await processCalculatorPathWithRegeneration(path, useCloud, cloudId)
      return
    }

    await processPathSingleFetch(path, useCloud, cloudId)
  }

  async function processCalculatorPathWithRegeneration(
    path: string,
    useCloud: boolean,
    cloudId?: AIProviderId
  ): Promise<void> {
    const fileLog: BroadUiPerFileLog = {
      path,
      rawFileChars: 0,
      validationPassed: false,
      appliedFile: false,
      providerUsed: 'none',
      modelUsed: 'none',
      attemptLogs: [],
    }

    let lastErrors: string[] = []

    for (let attempt = 1; attempt <= CALCULATOR_DIRECT_GEN_MAX_ATTEMPTS; attempt++) {
      const fetched = await fetchRawFileContent({
        settings: opts.settings,
        path,
        objective: opts.objective,
        promptVariant: attempt === 1 ? 'full' : 'regenerate',
        useCloud,
        providerId: cloudId,
        cloudTimeoutMs,
        localTimeoutMs,
        validationErrors: lastErrors,
        regenerationAttempt: attempt,
        log: logSink,
        fileProviderState,
      })

      const provider =
        fetched.kind === 'ok'
          ? fetched.providerUsed
          : fetched.kind === 'empty'
            ? fetched.providerUsed
            : fetched.providerUsed
      const model = fetched.kind === 'ok' ? fetched.model : fetched.model

      if (fetched.kind !== 'ok') {
        const failLog: DirectGenAttemptLog = {
          path,
          provider,
          model,
          promptVariant: useCloud ? 'cloud' : attempt === 1 ? 'full' : 'regenerate',
          responseChars: 0,
          preview: '',
          validation: 'skipped',
          validationErrors: [],
          applied: false,
          regenerationAttempt: attempt,
          rejectedFile: true,
          rejectionReasons: [fetched.kind === 'error' ? fetched.error : 'empty_response'],
          finalApplied: false,
          failureReason: fetched.kind === 'error' ? fetched.error : 'empty_response',
          emptyResponse: fetched.kind === 'empty',
        }
        fileLog.attemptLogs.push(failLog)
        attemptLogs.push(failLog)
        emitBroadUiDirectLog(
          logSink,
          formatCalculatorGenDiagnostic({
            rejectedFile: path,
            rejectionReasons: failLog.rejectionReasons ?? [],
            regenerationAttempt: attempt,
            provider,
            finalApplied: false,
          })
        )
        lastErrors = failLog.rejectionReasons ?? []
        if (attempt >= CALCULATOR_DIRECT_GEN_MAX_ATTEMPTS) {
          fileLog.failureReason = failLog.failureReason
          fileLog.providerUsed = provider
          fileLog.modelUsed = model
          fileLogs.push(fileLog)
          emitBroadUiDirectLog(
            logSink,
            `[broad-ui-direct] end file=${path} applied=false reason=${failLog.failureReason}`
          )
        }
        continue
      }

      const { raw, providerUsed, model: modelName } = fetched
      fileLog.rawFileChars = raw.length
      fileLog.providerUsed = providerUsed
      fileLog.modelUsed = modelName
      lastProviderUsed = providerUsed
      if (!providersTried.includes(providerUsed)) providersTried.push(providerUsed)

      const validated = validateRawFileContent(path, raw, opts.objective)
      fileLog.validationPassed = validated.ok

      const attemptLog: DirectGenAttemptLog = {
        path,
        provider: providerUsed,
        model: modelName,
        promptVariant: useCloud ? 'cloud' : attempt === 1 ? 'full' : 'regenerate',
        responseChars: raw.length,
        preview: previewDirectGenResponse(raw),
        validation: validated.ok ? 'passed' : 'failed',
        validationErrors: validated.errors,
        applied: false,
        regenerationAttempt: attempt,
        rejectedFile: !validated.ok,
        rejectionReasons: validated.errors,
        finalApplied: false,
        failureReason: validated.ok ? undefined : validated.errors[0] ?? 'validation failed',
      }
      fileLog.attemptLogs.push(attemptLog)
      attemptLogs.push(attemptLog)

      if (validated.cssLanguageLabelStripped) {
        emitBroadUiDirectLog(logSink, formatCssLanguageLabelStrippedLog(true))
      }

      emitBroadUiDirectLog(
        logSink,
        formatDirectGenValidationLog(
          path,
          validated.ok,
          validated.errors[0] ?? attemptLog.failureReason
        )
      )

      if (!validated.ok) {
        lastErrors = validated.errors
        emitBroadUiDirectLog(
          logSink,
          formatCalculatorGenDiagnostic({
            rejectedFile: path,
            rejectionReasons: validated.errors,
            regenerationAttempt: attempt,
            provider: providerUsed,
            finalApplied: false,
          })
        )
        if (attempt >= CALCULATOR_DIRECT_GEN_MAX_ATTEMPTS) {
          fileLog.failureReason = attemptLog.failureReason
          fileLogs.push(fileLog)
          if (useCloud && cloudId) {
            emitBroadUiDirectLog(
              logSink,
              formatDirectGenCloudResultLog({
                path,
                provider: cloudId,
                chars: raw.length,
                error: attemptLog.failureReason,
              })
            )
          }
          emitBroadUiDirectLog(
            logSink,
            `[broad-ui-direct] end file=${path} applied=false reason=${attemptLog.failureReason ?? 'validation'}`
          )
        }
        continue
      }

      const applyResult = await applyValidatedFile(path, validated.content)
      attemptLog.applied = applyResult.applied
      attemptLog.finalApplied = applyResult.applied
      emitBroadUiDirectLog(logSink, formatDirectGenApplyLog(path, applyResult.applied))
      emitBroadUiDirectLog(
        logSink,
        formatCalculatorGenDiagnostic({
          rejectedFile: path,
          rejectionReasons: [],
          regenerationAttempt: attempt,
          provider: providerUsed,
          finalApplied: applyResult.applied,
        })
      )

      if (!applyResult.applied) {
        lastErrors = [applyResult.failureReason ?? 'patch not applied to disk']
        attemptLog.rejectedFile = true
        attemptLog.rejectionReasons = lastErrors
        if (attempt >= CALCULATOR_DIRECT_GEN_MAX_ATTEMPTS) {
          fileLog.failureReason = applyResult.failureReason
          fileLogs.push(fileLog)
          emitBroadUiDirectLog(
            logSink,
            `[broad-ui-direct] end file=${path} applied=false reason=${applyResult.failureReason}`
          )
        }
        continue
      }

      fileLog.appliedFile = true
      if (useCloud && cloudId) {
        emitBroadUiDirectLog(
          logSink,
          formatDirectGenCloudResultLog({
            path,
            provider: cloudId,
            chars: raw.length,
          })
        )
      }
      fileLogs.push(fileLog)
      emitBroadUiDirectLog(
        logSink,
        `[broad-ui-direct] end file=${path} applied=true regenerationAttempt=${attempt}`
      )
      return
    }
  }

  async function processPathSingleFetch(
    path: string,
    useCloud: boolean,
    cloudId?: AIProviderId
  ): Promise<void> {
    const fetchChains: Array<{ useCloud: boolean; cloudProvider?: AIProviderId; label: string }> =
      useCloud && cloudId
        ? [
            { useCloud: true, cloudProvider: cloudId, label: 'cloud' },
            { useCloud: false, label: 'local_fallback' },
          ]
        : [{ useCloud: false, label: 'local' }]

    let fetchResult:
      | { raw: string; provider: AIProviderId; model: string; attempts: DirectGenAttemptLog[] }
      | { attempts: DirectGenAttemptLog[]; lastError: string }
      | null = null

    for (let chainIdx = 0; chainIdx < fetchChains.length; chainIdx++) {
      const chain = fetchChains[chainIdx]
      if (chain.label === 'local_fallback') {
        fileProviderState.beginLocalFallback(path)
        emitBroadUiDirectLog(logSink, formatCloudFallbackLocalLog(path))
      }

      const result = await tryFetchWithEmptyRetry({
        settings: opts.settings,
        path,
        objective: opts.objective,
        useCloud: chain.useCloud,
        cloudProvider: chain.cloudProvider,
        cloudTimeoutMs,
        localTimeoutMs,
        log: logSink,
        fileProviderState,
      })

      if ('raw' in result) {
        fetchResult = result
        break
      }

      const canFallback =
        chain.useCloud && chainIdx < fetchChains.length - 1
      emitBroadUiDirectLog(
        logSink,
        `[broad-ui-direct] cloud_attempt_failed file=${path} provider=${chain.cloudProvider ?? 'none'} reason="${result.lastError.replace(/"/g, "'")}" trying_local=${canFallback}`
      )

      if (canFallback) {
        if (chain.cloudProvider) {
          fileProviderState.markProviderTimedOut(path, chain.cloudProvider)
        }
        fileProviderState.beginLocalFallback(path)
        continue
      }

      fetchResult = result
      break
    }

    const fileLog: BroadUiPerFileLog = {
      path,
      rawFileChars: 0,
      validationPassed: false,
      appliedFile: false,
      providerUsed: 'none',
      modelUsed: 'none',
      attemptLogs: [],
    }

    if (!fetchResult || !('raw' in fetchResult)) {
      const failed = fetchResult ?? {
        attempts: [],
        lastError: CLOUD_GENERATION_FAILED_CODE,
      }

      fileLog.attemptLogs = failed.attempts
      attemptLogs.push(...failed.attempts)
      fileLog.failureReason = failed.lastError
      fileLog.providerUsed = failed.attempts.at(-1)?.provider ?? cloudId ?? 'ollama'
      fileLog.modelUsed = failed.attempts.at(-1)?.model ?? 'none'
      fileLogs.push(fileLog)

      const isLocalFail =
        failed.lastError === LOCAL_GENERATION_TIMEOUT_CODE ||
        failed.lastError.includes(LOCAL_GENERATION_TIMEOUT_CODE)
      emitBroadUiDirectLog(
        logSink,
        isLocalFail
          ? formatLocalGenerationFailedDetail({
              path,
              provider: fileLog.providerUsed,
              model: fileLog.modelUsed,
              reason: failed.lastError,
            })
          : formatCloudGenerationFailedDetail({
              path,
              provider: fileLog.providerUsed,
              reason: failed.lastError,
            })
      )
      if (useCloud && cloudId) {
        emitBroadUiDirectLog(
          logSink,
          formatDirectGenCloudResultLog({
            path,
            provider: cloudId,
            chars: 0,
            error: failed.lastError,
          })
        )
      }
      emitBroadUiDirectLog(
        logSink,
        `[broad-ui-direct] end file=${path} applied=false reason=${failed.lastError}`
      )
      return
    }

    const { raw, provider, model, attempts: fetchAttempts } = fetchResult
    fileLog.rawFileChars = raw.length
    fileLog.providerUsed = provider
    fileLog.modelUsed = model
    lastProviderUsed = provider
    if (!providersTried.includes(provider)) providersTried.push(provider)

    if (fileProviderState.isLocalFallbackActive(path)) {
      emitBroadUiDirectLog(
        logSink,
        formatLocalFallbackResultLog({ path, provider, chars: raw.length })
      )
    }

    const validated = validateRawFileContent(path, raw, opts.objective)
    fileLog.validationPassed = validated.ok

    const validationLog: DirectGenAttemptLog = {
      path,
      provider,
      model,
      promptVariant: useCloud ? 'cloud' : fetchAttempts[0]?.promptVariant ?? 'full',
      responseChars: raw.length,
      preview: previewDirectGenResponse(raw),
      validation: validated.ok ? 'passed' : 'failed',
      validationErrors: validated.errors,
      applied: false,
      failureReason: validated.ok ? undefined : validated.errors[0] ?? 'validation failed',
    }
    fileLog.attemptLogs = [...fetchAttempts, validationLog]
    attemptLogs.push(...fileLog.attemptLogs)

    emitBroadUiDirectLog(
      logSink,
      formatDirectGenValidationLog(
        path,
        validated.ok,
        validated.errors[0] ?? validationLog.failureReason
      )
    )

    if (!validated.ok) {
      fileLog.failureReason = validationLog.failureReason
      fileLogs.push(fileLog)
      if (useCloud && cloudId) {
        emitBroadUiDirectLog(
          logSink,
          formatDirectGenCloudResultLog({
            path,
            provider: cloudId,
            chars: raw.length,
            error: validationLog.failureReason,
          })
        )
      }
      emitBroadUiDirectLog(
        logSink,
        `[broad-ui-direct] end file=${path} applied=false reason=${validationLog.failureReason ?? 'validation'}`
      )
      return
    }

    const applyResult = await applyValidatedFile(path, validated.content)
    validationLog.applied = applyResult.applied
    emitBroadUiDirectLog(logSink, formatDirectGenApplyLog(path, applyResult.applied))
    if (!applyResult.applied) {
      fileLog.failureReason = applyResult.failureReason
      validationLog.failureReason = applyResult.failureReason
    } else {
      fileLog.appliedFile = true
      if (fileProviderState.isLocalFallbackActive(path)) {
        emitBroadUiDirectLog(logSink, formatLocalFallbackAppliedLog(path))
      }
    }

    if (useCloud && cloudId && !fileProviderState.isLocalFallbackActive(path)) {
      emitBroadUiDirectLog(
        logSink,
        formatDirectGenCloudResultLog({
          path,
          provider: cloudId,
          chars: raw.length,
          error: applyResult.applied ? undefined : applyResult.failureReason,
        })
      )
    }

    fileLogs.push(fileLog)
    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-direct] end file=${path} applied=${applyResult.applied}`
    )
  }

  const startWithCloud = preferCloudFirst && cloudFallbackEnabled
  if (startWithCloud) {
    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-direct] greenfield_cloud_first=true provider=${cloudProviders[0]}`
    )
  }

  for (const path of paths) {
    await processPath(
      path,
      startWithCloud,
      startWithCloud ? cloudProviders[0] : undefined
    )
  }

  const unappliedAfterLocal = paths.filter((p) => !appliedPaths.includes(p))
  if (unappliedAfterLocal.length && startWithCloud) {
    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-direct] cloud_fallback_local_remaining paths=${unappliedAfterLocal.join(',')}`
    )
    for (const path of unappliedAfterLocal) {
      await processPath(path, false)
    }
  }

  const unappliedAfterRetry = paths.filter((p) => !appliedPaths.includes(p))
  if (unappliedAfterRetry.length && cloudFallbackEnabled && !startWithCloud) {
    const cloudId = cloudProviders[0]
    if (!providersTried.includes(cloudId)) providersTried.push(cloudId)
    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-direct] cloud_fallback_begin provider=${cloudId} paths=${unappliedAfterRetry.join(',')}`
    )

    for (const path of unappliedAfterRetry) {
      await processPath(path, true, cloudId)
    }
  } else if (unappliedAfterRetry.length && !startWithCloud) {
    emitBroadUiDirectLog(
      logSink,
      `[broad-ui-direct] cloud_fallback_skipped paths=${unappliedAfterRetry.join(',')}`
    )
  }

  if (fileAttemptsStarted === 0) {
    emitBroadUiDirectLog(
      logSink,
      formatDirectGenInternalErrorLog('direct generation exited before attempting files')
    )
  }

  const failedFiles = fileLogs
    .filter((l) => !l.appliedFile)
    .map((l) => ({
      path: l.path,
      reason: l.failureReason ?? 'not applied',
      provider: l.providerUsed,
    }))
  const integrationResult = await finalizeGreenfieldAppIntegration({
    plannedPaths: paths,
    appliedPaths,
    failures: failedFiles,
    fileContentsByPath: generatedContentsByPath,
    projectId: opts.project.id,
    sessionId: opts.sessionId,
    objective: opts.objective,
    settings: opts.settings,
    allowDiskApply: opts.allowDiskApply,
    runCreatedFiles: opts.runCreatedFiles,
    runCreatedFilePaths: opts.runCreatedFilePaths,
    onLog: (line) => emitBroadUiDirectLog(logSink, line),
  })
  for (const p of integrationResult.patches) {
    if (!patches.some((x) => x.id === p.id)) patches.push(p)
  }
  const ok = integrationResult.completion.complete
  const partialApplied = !ok && appliedPaths.length > 0
  const failureDetail = ok
    ? undefined
    : formatGreenfieldGenerationFailure({
        plannedPaths: paths,
        appliedPaths,
        failed: failedFiles,
        providersTried,
        lastProviderUsed,
        objective: opts.objective,
      })
  if (failureDetail) {
    emitBroadUiDirectLog(logSink, formatGreenfieldGenerationFailureLog({
      plannedPaths: paths,
      appliedPaths,
      failed: failedFiles,
      providersTried,
      lastProviderUsed,
    }))
  }

  return {
    ok,
    partialApplied: partialApplied || undefined,
    partialAppliedReason: partialApplied
      ? `${PARTIAL_APPLIED_REASON}. ${failureDetail ?? ''}`
      : undefined,
    patches,
    appliedPaths,
    steps,
    fileLogs,
    attemptLogs,
    providersTried: providersTried.length ? providersTried : ['ollama'],
    lastProviderUsed,
    broadUiDirectGeneration: true,
    ...(ok ? {} : { failureReason: failureDetail }),
  }
}

export function defaultCommandsAfterBroadUiDirectGen(objective: string): string[] {
  if (isGreenfieldCreatePrompt(objective)) {
    return ['npx tsc --noEmit', 'npm run build']
  }
  if (isBroadUiRebuildIntent(objective) && /\b(build|verify|npm)\b/i.test(objective)) {
    return ['npm run build']
  }
  if (/\bcalculator\b/i.test(objective)) {
    return ['npm run build']
  }
  return []
}
