import type { AppSettings } from '@/types'
import type { AgentPatch } from '@/types/agent'
import type { AIProviderId } from '@/lib/ai/types'
import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { buildAppEntryGenerationPromptLines } from '@/lib/agent/app-tsx-generation-rules'
import {
  isGreenfieldAppPlaceholderShell,
  requiresGreenfieldAppIntegration,
  resolveGreenfieldAppEntryPath,
} from '@/lib/agent/app-tsx-greenfield-placeholder'
import {
  buildAppAssemblyPlan,
  relativeImportPathFromApp,
  type AppAssemblyPlan,
} from '@/lib/agent/app-tsx-assembly-plan'
import { validateIntegratedGreenfieldApp } from '@/lib/agent/app-tsx-assembly-validation'
import {
  buildReliableAssemblyRelatedFiles,
  mergeStubContractsOverComponents,
  relatedFilesFromContentMap,
} from '@/lib/agent/greenfield-lib-signature-validation'
import { buildStubComponentFilesMap } from '@/lib/agent/greenfield-component-stubs'
import {
  buildDeterministicIntegratedApp,
  isValidDeterministicAssemblyCandidate,
} from '@/lib/agent/app-tsx-deterministic-assembly'
import { applyGreenfieldBundleFile } from '@/lib/agent/bundle-file-apply'
import {
  buildDirectGenStreamOptions,
  resolveDirectGenProviderModel,
  validateRawFileContent,
} from '@/lib/agent/broad-ui-direct-generation'
import { invokeWithCloudFileTimeout } from '@/lib/agent/cloud-direct-gen-timeout'
import {
  cloudGenerationProviderOrder,
  formatProviderFailedLog,
} from '@/lib/agent/provider-manager'
import { hasCloudCodingProvider } from '@/lib/agent/greenfield-run-policy'
import { stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'
import { readProjectFile } from '@/lib/ide/files'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import {
  evaluateGreenfieldCompletion,
  type GreenfieldCompletionResult,
} from '@/lib/agent/greenfield-completion'

const MAX_SNIPPET_CHARS = 2_400
const APP_ASSEMBLY_CLOUD_TIMEOUT_MS = 90_000
export const MAX_APP_ASSEMBLY_PROVIDER_ATTEMPTS = 3
const FAILED_CONTENT_LOG_CHARS = 12_000

export function formatAppAssemblyPhaseLog(phase: string, detail?: string): string {
  return detail
    ? `[app-assembly] phase=${phase} ${detail}`
    : `[app-assembly] phase=${phase}`
}

/** Log + return lines for stream diagnostics when assembly output fails validation. */
export function logFailedAssemblyContent(
  path: string,
  content: string,
  errors: string[],
  onLog?: (line: string) => void
): void {
  const preview = content.slice(0, FAILED_CONTENT_LOG_CHARS)
  onLog?.(
    formatAppAssemblyPhaseLog(
      'failed_content',
      `path=${path} chars=${content.length} errors=${errors.join(' | ').slice(0, 400)}`
    )
  )
  const chunkSize = 900
  for (let i = 0; i < preview.length; i += chunkSize) {
    const chunk = preview.slice(i, i + chunkSize)
    onLog?.(
      formatAppAssemblyPhaseLog(
        'failed_content_body',
        `offset=${i} ${chunk.replace(/\n/g, '\\n')}`
      )
    )
  }
}

export function buildAppAssemblyUserPrompt(opts: {
  objective: string
  plan: AppAssemblyPlan
  fileSnippets: Array<{ path: string; content: string }>
  validationErrors?: string[]
  contractBlock?: string
  attempt?: number
}): string {
  const { plan, fileSnippets, objective, validationErrors, contractBlock, attempt } =
    opts
  const importLines = plan.componentPaths.map((p) => {
    const name = p.split('/').pop()?.replace(/\.(tsx|jsx)$/i, '') ?? ''
    return `- import ${name} from '${relativeImportPathFromApp(plan.appPath, p)}'`
  })
  const libLines = plan.libPaths.map((p) => {
    const base = p.split('/').pop()?.replace(/\.ts$/i, '') ?? ''
    return `- use helpers from '${relativeImportPathFromApp(plan.appPath, p)}' when appropriate (${base})`
  })

  const snippets = fileSnippets
    .map((f) => `### ${f.path}\n${truncateSnippet(f.content)}`)
    .join('\n\n')

  const errorsBlock = validationErrors?.length
    ? `\nFix these validation errors:\n${validationErrors.map((e) => `- ${e}`).join('\n')}\n`
    : ''

  const attemptNote =
    attempt && attempt > 1
      ? `Assembly retry attempt ${attempt} of ${MAX_APP_ASSEMBLY_PROVIDER_ATTEMPTS}.`
      : ''

  return [
    `Return ONLY the complete raw source for ${plan.appPath}.`,
    'No JSON. No markdown fences. No explanations.',
    attemptNote,
    '',
    'You are assembling the main App entry for a multi-file greenfield dashboard.',
    'The feature modules already exist — wire them together in App.tsx.',
    '',
    'TSX SAFETY (required):',
    '- Do NOT use angle-bracket generics in this file (no useState<T>, no FC<T>).',
    '- Use `useState([] as ItemType[])` for typed state instead of useState<ItemType[]>([]).',
    '- Do not put arrow functions with > inside JSX attributes — hoist handlers above return.',
    '- Every import must match an existing planned file path exactly.',
    '- Do not invent components (no ExpenseItem, ExpenseList, etc.) — only listed modules.',
    '',
    'REQUIRED:',
    '- export default function App() with a real dashboard layout.',
    '- Import and render EVERY listed component in the main UI (not lazy placeholders).',
    ...importLines,
    plan.typesPath
      ? `- Import canonical entity types from '${relativeImportPathFromApp(plan.appPath, plan.typesPath)}' (use in state/handlers as needed).`
      : '',
    ...libLines,
    '',
    'FORBIDDEN (reject-level):',
    '- "App shell ready", "extend with your features", "Generated under projects/"',
    '- Empty stub UI, Vite demo page, or placeholder-only markup',
    '',
    ...buildAppEntryGenerationPromptLines({
      existingComponentPaths: plan.componentPaths,
      objective,
    }),
    contractBlock ?? '',
    errorsBlock,
    '',
    'Generated modules (reference only):',
    snippets,
    '',
    `Task: ${objective}`,
  ]
    .filter(Boolean)
    .join('\n')
}

function truncateSnippet(content: string): string {
  const t = content.trim()
  if (t.length <= MAX_SNIPPET_CHARS) return t
  return `${t.slice(0, MAX_SNIPPET_CHARS)}\n/* … truncated … */`
}

export interface RunGreenfieldAppAssemblyOpts {
  projectId: string
  sessionId: string
  objective: string
  settings: AppSettings
  plannedPaths: string[]
  fileContentsByPath?: Map<string, string>
  contractBlock?: string
  allowDiskApply: boolean
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: string[]
  onLog?: (line: string) => void
  /** Test hook: bypass network when set. */
  generateAppContent?: (
    prompt: string,
    plan: AppAssemblyPlan,
    attempt: number
  ) => Promise<string | null>
  /** Reliable expense tracker: skip cloud App assembly; validate against stub contracts. */
  reliableExpenseTracker?: boolean
  stubComponentContracts?: Record<string, string>
}

export interface RunGreenfieldAppAssemblyResult {
  ok: boolean
  patch?: AgentPatch
  content?: string
  reason?: string
  usedDeterministicFallback?: boolean
  providerAttempts?: number
  lastFailedContent?: string
}

type ValidateAssemblyOutcome =
  | { ok: true; content: string }
  | { ok: false; errors: string[]; content: string }

function validateAssemblyCandidate(
  path: string,
  raw: string,
  objective: string,
  plan: AppAssemblyPlan,
  relatedFiles?: Record<string, string>,
  assemblyOpts?: { reliableExpenseTracker?: boolean }
): ValidateAssemblyOutcome {
  if (isGreenfieldAppPlaceholderShell(raw)) {
    return {
      ok: false,
      errors: ['Generated App.tsx is a placeholder shell'],
      content: raw,
    }
  }
  const syntax = validateRawFileContent(path, raw, objective)
  if (!syntax.ok) {
    return { ok: false, errors: syntax.errors, content: syntax.content }
  }
  const integration = validateIntegratedGreenfieldApp(
    syntax.content,
    plan,
    relatedFiles
  )
  if (!integration.ok) {
    return { ok: false, errors: integration.errors, content: syntax.content }
  }
  return { ok: true, content: syntax.content }
}

async function loadFileSnippet(
  projectId: string,
  path: string,
  cache: Map<string, string>
): Promise<string> {
  const norm = normalizeRepoPath(path) || path
  const cached = cache.get(norm) ?? cache.get(path)
  if (cached != null) return cached
  const res = await readProjectFile(projectId, norm)
  return res.content ?? ''
}

async function fetchAssembledAppFromProviders(
  settings: AppSettings,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  onLog?: (line: string) => void
): Promise<{ raw: string; provider: AIProviderId } | null> {
  if (!hasCloudCodingProvider(settings)) return null
  const providers = cloudGenerationProviderOrder(settings)
  for (const providerId of providers) {
    if (providerId === 'ollama') continue
    const streamOpts = buildDirectGenStreamOptions(true, providerId)
    const { model } = resolveDirectGenProviderModel(settings, true, providerId)
    onLog?.(formatAppAssemblyPhaseLog('provider_attempt', `provider=${providerId} model=${model}`))
    try {
      const raw = await invokeWithCloudFileTimeout(
        ({ signal }) =>
          completeChatForAgent(
            settings,
            [
              {
                role: 'system',
                content:
                  'Return ONLY raw TypeScript/TSX source for src/App.tsx. No JSON. No markdown.',
              },
              ...messages,
            ],
            { ...streamOpts, signal }
          ),
        {
          path: 'src/App.tsx',
          provider: providerId,
          timeoutMs: APP_ASSEMBLY_CLOUD_TIMEOUT_MS,
        }
      )
      if (raw?.trim()) {
        return { raw: stripMarkdownFences(raw).trim(), provider: providerId }
      }
      onLog?.(
        formatAppAssemblyPhaseLog(
          'provider_empty',
          `provider=${providerId} model=${model}`
        )
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      onLog?.(formatProviderFailedLog(providerId, msg))
      onLog?.(formatAppAssemblyPhaseLog('provider_error', `provider=${providerId} ${msg.slice(0, 200)}`))
    }
  }
  return null
}

async function applyAssembledContent(
  opts: RunGreenfieldAppAssemblyOpts,
  plan: AppAssemblyPlan,
  content: string,
  cache: Map<string, string>
): Promise<RunGreenfieldAppAssemblyResult> {
  const applyResult = await applyGreenfieldBundleFile({
    projectId: opts.projectId,
    sessionId: opts.sessionId,
    path: plan.appPath,
    fullContent: content,
    objective: opts.objective,
    allowDiskApply: opts.allowDiskApply,
    runCreatedFiles: opts.runCreatedFiles,
    runCreatedFilePaths: opts.runCreatedFilePaths,
    summary: 'Greenfield App.tsx assembly',
    onLog: opts.onLog,
  })

  if (!applyResult.ok || !applyResult.patch) {
    opts.onLog?.(
      formatAppAssemblyPhaseLog('failed', `reason=${applyResult.reason ?? 'apply_failed'}`)
    )
    return { ok: false, reason: applyResult.reason ?? 'app_assembly_apply_failed' }
  }

  cache.set(plan.appPath, content)
  opts.fileContentsByPath?.set(plan.appPath, content)
  opts.onLog?.(formatAppAssemblyPhaseLog('succeeded', `path=${plan.appPath}`))
  return { ok: true, patch: applyResult.patch, content }
}

export async function runGreenfieldAppAssembly(
  opts: RunGreenfieldAppAssemblyOpts
): Promise<RunGreenfieldAppAssemblyResult> {
  const plan = buildAppAssemblyPlan(opts.plannedPaths)
  if (!plan) {
    return { ok: false, reason: 'no_assembly_plan' }
  }

  const cache = new Map(opts.fileContentsByPath ?? [])
  const snippetPaths = [
    ...plan.componentPaths,
    ...plan.libPaths,
    ...(plan.typesPath ? [plan.typesPath] : []),
  ]
  const fileSnippets: Array<{ path: string; content: string }> = []
  for (const p of snippetPaths) {
    const content = await loadFileSnippet(opts.projectId, p, cache)
    if (content.trim()) fileSnippets.push({ path: p, content })
  }

  const typesContent = plan.typesPath
    ? await loadFileSnippet(opts.projectId, plan.typesPath, cache)
    : undefined
  const apiPath = plan.libPaths.find((p) => /\/api\.ts$/i.test(p))
  const authPath = plan.libPaths.find((p) => /\/auth\.ts$/i.test(p))
  const apiContent = apiPath
    ? await loadFileSnippet(opts.projectId, apiPath, cache)
    : undefined
  const authContent = authPath
    ? await loadFileSnippet(opts.projectId, authPath, cache)
    : undefined
  const componentFiles = relatedFilesFromContentMap(cache)
  const stubContracts =
    opts.stubComponentContracts ??
    (opts.reliableExpenseTracker
      ? buildStubComponentFilesMap(opts.plannedPaths, opts.objective)
      : undefined)
  const relatedFiles = buildReliableAssemblyRelatedFiles(
    componentFiles,
    stubContracts,
    opts.reliableExpenseTracker
  )
  const componentFilesForAssembly =
    opts.reliableExpenseTracker && stubContracts && Object.keys(stubContracts).length
      ? stubContracts
      : mergeStubContractsOverComponents(componentFiles, stubContracts) ?? componentFiles

  let validationErrors: string[] | undefined
  const currentApp =
    cache.get(plan.appPath) ??
    (await loadFileSnippet(opts.projectId, plan.appPath, cache))
  if (currentApp.trim()) {
    const integration = validateIntegratedGreenfieldApp(currentApp, plan)
    if (!integration.ok) validationErrors = integration.errors
  }

  opts.onLog?.(formatAppAssemblyPhaseLog('started', `components=${plan.componentNames.join(',')}`))

  let lastFailedContent: string | undefined
  let providerAttempts = 0

  if (opts.reliableExpenseTracker) {
    opts.onLog?.(
      formatAppAssemblyPhaseLog('reliable_skip_providers', `path=${plan.appPath}`)
    )
  } else {
  for (let attempt = 1; attempt <= MAX_APP_ASSEMBLY_PROVIDER_ATTEMPTS; attempt++) {
    providerAttempts = attempt
    const prompt = buildAppAssemblyUserPrompt({
      objective: opts.objective,
      plan,
      fileSnippets,
      validationErrors,
      contractBlock: opts.contractBlock,
      attempt,
    })

    if (attempt > 1) {
      opts.onLog?.(
        formatAppAssemblyPhaseLog(
          'retry',
          `attempt=${attempt} errors=${validationErrors?.join('; ') ?? ''}`
        )
      )
    }

    let raw: string | null = null
    if (opts.generateAppContent) {
      raw = await opts.generateAppContent(prompt, plan, attempt)
    } else {
      const fetched = await fetchAssembledAppFromProviders(
        opts.settings,
        [{ role: 'user', content: prompt }],
        opts.onLog
      )
      raw = fetched?.raw ?? null
    }

    if (!raw?.trim()) {
      opts.onLog?.(formatAppAssemblyPhaseLog('attempt_failed', 'reason=no_model_output'))
      continue
    }

    const outcome = validateAssemblyCandidate(
      plan.appPath,
      raw,
      opts.objective,
      plan,
      relatedFiles
    )
    if (outcome.ok) {
      const applied = await applyAssembledContent(opts, plan, outcome.content, cache)
      return { ...applied, providerAttempts, usedDeterministicFallback: false }
    }

    lastFailedContent = outcome.content
    validationErrors = outcome.errors
    cache.set(`__assembly_failed_${plan.appPath}`, outcome.content)
    opts.fileContentsByPath?.set(`__assembly_failed_${plan.appPath}`, outcome.content)
    logFailedAssemblyContent(plan.appPath, outcome.content, outcome.errors, opts.onLog)
    opts.onLog?.(
      formatAppAssemblyPhaseLog(
        'validation_failed',
        `attempt=${attempt} errors=${outcome.errors.join('; ')}`
      )
    )
  }
  }

  opts.onLog?.(formatAppAssemblyPhaseLog('deterministic_fallback', `path=${plan.appPath}`))
  const deterministic = buildDeterministicIntegratedApp(plan, {
    objective: opts.objective,
    typesFileContent: typesContent,
    apiFileContent: apiContent,
    authFileContent: authContent,
    componentFiles: componentFilesForAssembly,
  })

  if (!isValidDeterministicAssemblyCandidate(deterministic, plan)) {
    opts.onLog?.(formatAppAssemblyPhaseLog('failed', 'reason=deterministic_invalid'))
    return {
      ok: false,
      reason: 'app_assembly_deterministic_invalid',
      providerAttempts,
      lastFailedContent,
    }
  }

  const detOutcome = validateAssemblyCandidate(
    plan.appPath,
    deterministic,
    opts.objective,
    plan,
    relatedFiles,
    { reliableExpenseTracker: opts.reliableExpenseTracker }
  )
  if (!detOutcome.ok) {
    logFailedAssemblyContent(
      plan.appPath,
      deterministic,
      detOutcome.errors,
      opts.onLog
    )
    opts.onLog?.(formatAppAssemblyPhaseLog('failed', 'reason=deterministic_validation_failed'))
    return {
      ok: false,
      reason: detOutcome.errors[0] ?? 'app_assembly_deterministic_validation_failed',
      providerAttempts,
      lastFailedContent,
    }
  }

  const applied = await applyAssembledContent(opts, plan, detOutcome.content, cache)
  return {
    ...applied,
    providerAttempts,
    usedDeterministicFallback: applied.ok,
    lastFailedContent,
  }
}

export interface FinalizeGreenfieldAppIntegrationOpts {
  plannedPaths: string[]
  appliedPaths: string[]
  failures: Array<{ path: string; reason: string; provider?: string }>
  fileContentsByPath: Map<string, string>
  projectId: string
  sessionId: string
  objective: string
  settings: AppSettings
  contractBlock?: string
  allowDiskApply: boolean
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: string[]
  onLog?: (line: string) => void
  generateAppContent?: RunGreenfieldAppAssemblyOpts['generateAppContent']
  reliableExpenseTracker?: boolean
  stubComponentContracts?: Record<string, string>
}

/** True when planned dashboard components are on disk — safe to assemble App.tsx. */
export function greenfieldComponentsReadyForAppAssembly(
  plannedPaths: string[],
  appliedPaths: string[]
): boolean {
  const appliedSet = new Set(
    appliedPaths.map((p) => normalizeRepoPath(p)).filter((p): p is string => !!p)
  )
  const componentPaths = plannedPaths
    .map((p) => normalizeRepoPath(p))
    .filter((p): p is string => !!p && /\/components\/[^/]+\.tsx$/i.test(p))
  if (!componentPaths.length) return false
  return componentPaths.every((p) => appliedSet.has(p))
}

export function shouldRunGreenfieldAppAssembly(opts: {
  plannedPaths: string[]
  appliedPaths: string[]
  appEntryContent: string | null
  appPath: string | null
  fileContentsByPath?: Map<string, string>
  reliableExpenseTracker?: boolean
  stubComponentContracts?: Record<string, string>
}): boolean {
  if (!opts.appPath) return false
  if (!requiresGreenfieldAppIntegration(opts.plannedPaths)) return false
  if (!greenfieldComponentsReadyForAppAssembly(opts.plannedPaths, opts.appliedPaths)) {
    return false
  }

  const normApp = normalizeRepoPath(opts.appPath) || opts.appPath
  const appApplied = opts.appliedPaths.some(
    (a) => (normalizeRepoPath(a) || a) === normApp
  )

  if (!appApplied) return true

  const content = opts.appEntryContent
  if (!content?.trim()) return true
  if (isGreenfieldAppPlaceholderShell(content)) return true

  if (opts.reliableExpenseTracker) {
    return false
  }

  const plan = buildAppAssemblyPlan(opts.plannedPaths)
  const related = mergeStubContractsOverComponents(
    relatedFilesFromContentMap(opts.fileContentsByPath),
    opts.stubComponentContracts
  )
  if (plan && !validateIntegratedGreenfieldApp(content, plan, related).ok) {
    return true
  }

  return false
}

export interface FinalizeGreenfieldAppIntegrationResult {
  completion: GreenfieldCompletionResult
  patches: AgentPatch[]
  appEntryContent: string | null
  assemblyAttempted: boolean
  assemblySucceeded: boolean
  usedDeterministicFallback?: boolean
}

/** Run App assembly when needed, then evaluate greenfield completion including App integration. */
export async function finalizeGreenfieldAppIntegration(
  opts: FinalizeGreenfieldAppIntegrationOpts
): Promise<FinalizeGreenfieldAppIntegrationResult> {
  const patches: AgentPatch[] = []
  const appPath = resolveGreenfieldAppEntryPath(opts.plannedPaths)
  let appEntryContent: string | null = null
  if (appPath) {
    appEntryContent =
      opts.fileContentsByPath.get(appPath) ??
      opts.fileContentsByPath.get(normalizeRepoPath(appPath) || appPath) ??
      null
  }

  let assemblyAttempted = false
  let assemblySucceeded = false
  let usedDeterministicFallback = false

  const runAssembly =
    appPath &&
    shouldRunGreenfieldAppAssembly({
      plannedPaths: opts.plannedPaths,
      appliedPaths: opts.appliedPaths,
      appEntryContent,
      appPath,
      fileContentsByPath: opts.fileContentsByPath,
      reliableExpenseTracker: opts.reliableExpenseTracker,
      stubComponentContracts: opts.stubComponentContracts,
    })

  if (runAssembly) {
      assemblyAttempted = true
      opts.onLog?.(formatAppAssemblyPhaseLog('post_bundle', `path=${appPath}`))
      const assembly = await runGreenfieldAppAssembly({
        projectId: opts.projectId,
        sessionId: opts.sessionId,
        objective: opts.objective,
        settings: opts.settings,
        plannedPaths: opts.plannedPaths,
        fileContentsByPath: opts.fileContentsByPath,
        contractBlock: opts.contractBlock,
        allowDiskApply: opts.allowDiskApply,
        runCreatedFiles: opts.runCreatedFiles,
        runCreatedFilePaths: opts.runCreatedFilePaths,
        onLog: opts.onLog,
        generateAppContent: opts.generateAppContent,
        reliableExpenseTracker: opts.reliableExpenseTracker,
        stubComponentContracts: opts.stubComponentContracts,
      })
      usedDeterministicFallback = assembly.usedDeterministicFallback === true
      if (assembly.ok && assembly.patch) {
        assemblySucceeded = true
        patches.push(assembly.patch)
        if (!opts.appliedPaths.includes(appPath)) {
          opts.appliedPaths.push(appPath)
        }
        appEntryContent = assembly.content ?? appEntryContent
        if (appEntryContent) {
          opts.fileContentsByPath.set(appPath, appEntryContent)
        }
      } else if (assembly.lastFailedContent) {
        opts.fileContentsByPath.set(
          `__assembly_failed_${appPath}`,
          assembly.lastFailedContent
        )
      }
  }

  const completion = evaluateGreenfieldCompletion({
    plannedPaths: opts.plannedPaths,
    appliedPaths: opts.appliedPaths,
    failures: opts.failures,
    appEntryContent,
  })

  return {
    completion,
    patches,
    appEntryContent,
    assemblyAttempted,
    assemblySucceeded,
    usedDeterministicFallback,
  }
}
