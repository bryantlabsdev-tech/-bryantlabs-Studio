import type { AppSettings } from '@/types'
import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { runCssRegenerationPipeline } from '@/lib/agent/full-regeneration/css-regeneration'
import { resolveRegenerationTarget } from '@/lib/agent/full-regeneration/target'
import {
  buildGenericCssScaffold,
  buildGenericReactScaffold,
} from '@/lib/agent/full-regeneration/generic-scaffold'
import {
  containsPlaceholderScaffoldContent,
  MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
  shouldAllowGenericScaffoldFallback,
} from '@/lib/agent/scaffold-guard'
import { isMeaningfulContentChange } from '@/lib/agent/full-regeneration/hash'
import { parseFullRegenModelResponse } from '@/lib/agent/full-regeneration/parse-response'
import { autoRepairTsx } from '@/lib/agent/full-regeneration/repair'
import { normalizeTsxLineEndings } from '@/lib/agent/full-regeneration/sanitize'
import {
  getAppCreationFallbackContent,
  shouldUseAppCreationFallback,
} from '@/lib/agent/app-creation-fallback'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import {
  verifyImplementationCompleteness,
} from '@/lib/agent/implementation-verify'
import {
  FULL_REGEN_IMPLEMENTATION_CONTRACT,
  FULL_REGEN_JSON_CONTRACT,
  FULL_REGEN_NO_OP_MESSAGE,
  GENERIC_SCAFFOLD_MESSAGE,
  MAX_COMPILE_LOOP_REPAIRS,
  type FullRegenerationPipelineResult,
  type RunFullRegenerationPipelineOpts,
} from '@/lib/agent/full-regeneration/types'
import {
  formatOfficialDiagnostics,
  validateFullRegenTsx,
} from '@/lib/agent/full-regeneration/validate'

/** Single pass: parse → sanitize → repair → validate (no model, no scaffold). */
export function processFullRegenerationFromRaw(
  path: string,
  raw: string
): {
  content: string
  validation: ReturnType<typeof validateFullRegenTsx>
  repairs: string[]
  steps: string[]
} {
  const steps: string[] = []
  const repairs: string[] = []
  const content = processCandidateContent(path, raw, steps, repairs)
  const validation = validateFullRegenTsx(path, content)
  return { content, validation, repairs, steps }
}

export async function generateFullRegenModelRaw(opts: {
  path: string
  objective: string
  before: string
  settings: AppSettings
  regenerationHint?: string
  preferredCloud?: 'gemini' | 'openrouter' | 'groq'
}): Promise<string | null> {
  try {
    const hint = opts.regenerationHint?.trim()
    const raw = await completeChatForAgent(
      opts.settings,
      [
        {
          role: 'system',
          content: `You are a React/TSX file generator. ${FULL_REGEN_IMPLEMENTATION_CONTRACT}\n\n${FULL_REGEN_JSON_CONTRACT}${hint ? `\n\n${hint}` : ''}`,
        },
        {
          role: 'user',
          content: `Rewrite this file completely for the task.\n\nTask: ${opts.objective}\n\nFile: ${opts.path}\n\nCurrent file:\n${opts.before.slice(0, 6000)}`,
        },
      ],
      {
        mode: 'ask-repo',
        temperature: 0.15,
        numPredict: 4096,
        requestKind: 'full_regeneration',
        broadRebuild: true,
        forceCloud: true,
        preferredCloud: opts.preferredCloud,
      }
    )
    return raw.trim() || null
  } catch {
    return null
  }
}

function parseModelFailureResponse(raw: string): string | null {
  try {
    const trimmed = raw.trim()
    if (!trimmed.startsWith('{')) return null
    const data = JSON.parse(trimmed) as { failure?: boolean; reason?: string }
    if (data.failure === true) {
      return typeof data.reason === 'string' && data.reason.trim()
        ? data.reason.trim()
        : 'Model declined to implement'
    }
  } catch {
    /* not a failure object */
  }
  return null
}

async function requestCompileLoopRepair(opts: {
  path: string
  objective: string
  invalidCode: string
  diagnostic: string
  attempt: number
  settings: AppSettings
  repairChat?: RunFullRegenerationPipelineOpts['repairChat']
}): Promise<string | null> {
  if (opts.repairChat) {
    return opts.repairChat(opts.invalidCode, opts.diagnostic, opts.attempt)
  }

  try {
    const raw = await completeChatForAgent(
      opts.settings,
      [
        {
          role: 'system',
          content: `Fix TSX syntax errors. ${FULL_REGEN_JSON_CONTRACT} If you cannot return JSON, return only the complete corrected file with no markdown.`,
        },
        {
          role: 'user',
          content: `Task: ${opts.objective}\nFile: ${opts.path}\n\nParser error:\n${opts.diagnostic}\n\nInvalid file:\n${opts.invalidCode.slice(0, 8000)}\n\nReturn the complete corrected file only.`,
        },
      ],
      {
        mode: 'ask-repo',
        temperature: 0.1,
        numPredict: 4096,
        requestKind: 'full_regeneration',
        forceCloud: true,
      }
    )
    return raw.trim() || null
  } catch {
    return null
  }
}

function processCandidateContent(
  path: string,
  rawContent: string,
  stepsAcc: string[],
  repairsAcc: string[]
): string {
  const parsed = parseFullRegenModelResponse(rawContent, path)
  const raw = parsed?.fullContent ?? rawContent
  if (parsed) stepsAcc.push(`parse_${parsed.parseMode}`)

  if (isReactFile(path)) {
    const pre = preflightTsxForWrite(path, raw)
    stepsAcc.push(...pre.steps)
    if (!pre.validation.ok) repairsAcc.push('preflight_tsx_parse_failed')
    return pre.content
  }

  const repaired = autoRepairTsx(path, raw)
  repairsAcc.push(...repaired.repairs)
  return normalizeTsxLineEndings(repaired.content)
}

function applyAppCreationFallback(
  path: string,
  objective: string,
  before: string,
  stepsAcc: string[],
  repairsAcc: string[],
  settings?: AppSettings | null
): { content: string; validation: ReturnType<typeof validateFullRegenTsx> } | null {
  if (!shouldUseAppCreationFallback({ path, objective, before, settings })) return null
  const raw = getAppCreationFallbackContent(objective, path)
  const pre = preflightTsxForWrite(path, raw)
  stepsAcc.push('minimal_calculator_fallback', ...pre.steps)
  repairsAcc.push('builtin_calculator_template')
  if (!pre.validation.ok) return null
  return { content: pre.content, validation: pre.validation }
}

function genericFallbackForPath(path: string, objective: string): string {
  const target = resolveRegenerationTarget(path)
  if (target === 'css') return buildGenericCssScaffold(objective)
  if (isReactFile(path)) return buildGenericReactScaffold({ path, objective })
  return normalizeTsxLineEndings(
    `/* Safe scaffold */\n:root { font-family: system-ui, sans-serif; }\n`
  )
}

/**
 * Universal full regeneration: sanitize → extract → repair → official validate → compile-loop → generic scaffold.
 */
export async function runFullRegenerationPipeline(
  opts: RunFullRegenerationPipelineOpts
): Promise<FullRegenerationPipelineResult> {
  if (resolveRegenerationTarget(opts.path) === 'css') {
    return runCssRegenerationPipeline(opts)
  }

  const { path, objective, before, settings } = opts
  const sanitizeSteps: string[] = []
  const repairs: string[] = []
  let repairAttempts = 0
  let parseMode: FullRegenerationPipelineResult['parseMode'] = null

  let raw: string | null = opts.rawModelOutput ?? null
  if (raw == null && settings && isReactFile(path)) {
    raw = await generateFullRegenModelRaw({
      path,
      objective,
      before,
      settings,
      regenerationHint: opts.regenerationHint,
      preferredCloud: opts.preferredCloud,
    })
  }
  if (raw == null) {
    return {
      ok: false,
      fullContent: null,
      summary: '',
      parseMode: null,
      sanitizeSteps,
      repairs,
      repairAttempts: 0,
      usedGenericScaffold: false,
      validation: null,
      noOp: false,
      failureMessage: 'Could not generate file content',
    }
  }

  const modelFailure = parseModelFailureResponse(raw)
  if (modelFailure) {
    return {
      ok: false,
      fullContent: null,
      summary: '',
      parseMode: null,
      sanitizeSteps: [...sanitizeSteps, 'model_failure_object'],
      repairs,
      repairAttempts: 0,
      usedGenericScaffold: false,
      validation: null,
      noOp: false,
      failureMessage: MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
    }
  }

  const initialParsed = parseFullRegenModelResponse(raw, path)
  if (initialParsed) parseMode = initialParsed.parseMode

  let content = processCandidateContent(path, raw, sanitizeSteps, repairs)
  let validation = validateFullRegenTsx(path, content)
  let tsxParseFailures = validation.ok ? 0 : 1

  const allowNetworkRepair = Boolean(settings) && !opts.rawModelOutput
  while (
    !validation.ok &&
    repairAttempts < MAX_COMPILE_LOOP_REPAIRS &&
    (opts.repairChat || allowNetworkRepair)
  ) {
    repairAttempts++
    tsxParseFailures += 1
    const diagnostic = formatOfficialDiagnostics(validation)
    const repairRaw = await requestCompileLoopRepair({
      path,
      objective,
      invalidCode: content,
      diagnostic,
      attempt: repairAttempts,
      settings: settings!,
      repairChat: opts.repairChat,
    })
    if (!repairRaw) break

    sanitizeSteps.push(`compile_loop_repair_${repairAttempts}`)
    content = processCandidateContent(path, repairRaw, sanitizeSteps, repairs)
    validation = validateFullRegenTsx(path, content)
    if (!validation.ok) tsxParseFailures += 1
  }

  if (!validation.ok && tsxParseFailures >= 2) {
    const fallback = applyAppCreationFallback(
      path,
      objective,
      before,
      sanitizeSteps,
      repairs,
      settings
    )
    if (fallback) {
      content = fallback.content
      validation = fallback.validation
      sanitizeSteps.push('fallback_after_tsx_parse_failures')
    }
  }

  const allowScaffold =
    opts.skipGenericScaffold === true
      ? false
      : shouldAllowGenericScaffoldFallback(objective, {
          allowGenericScaffold: opts.allowGenericScaffold,
        })

  let usedGenericScaffold = false
  if (!validation.ok && allowScaffold) {
    content = genericFallbackForPath(path, objective)
    const repaired = autoRepairTsx(path, content)
    content = repaired.content
    repairs.push('generic_scaffold', ...repaired.repairs)
    validation = validateFullRegenTsx(path, content)
    usedGenericScaffold = true
    sanitizeSteps.push('generic_scaffold_fallback')
  } else if (!validation.ok) {
    sanitizeSteps.push('skip_generic_scaffold')
  }

  if (!validation.ok) {
    const fallback = applyAppCreationFallback(path, objective, before, sanitizeSteps, repairs)
    if (fallback) {
      content = fallback.content
      validation = fallback.validation
      sanitizeSteps.push('fallback_final_validation')
    } else {
      return {
        ok: false,
        fullContent: null,
        summary: '',
        parseMode,
        sanitizeSteps,
        repairs,
        repairAttempts,
        usedGenericScaffold: false,
        validation,
        noOp: false,
        failureMessage: MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
      }
    }
  }

  if (containsPlaceholderScaffoldContent(content) && !allowScaffold) {
    return {
      ok: false,
      fullContent: null,
      summary: '',
      parseMode,
      sanitizeSteps,
      repairs,
      repairAttempts,
      usedGenericScaffold: false,
      validation,
      noOp: false,
      failureMessage: MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
    }
  }

  if (!isMeaningfulContentChange(before, content)) {
    const fallback = applyAppCreationFallback(
      path,
      objective,
      before,
      sanitizeSteps,
      repairs,
      settings
    )
    if (fallback) {
      content = fallback.content
      validation = fallback.validation
      usedGenericScaffold = false
      sanitizeSteps.push('fallback_noop_creation')
    } else {
      return {
        ok: false,
        fullContent: content,
        summary: usedGenericScaffold ? GENERIC_SCAFFOLD_MESSAGE : 'Full component regeneration',
        parseMode,
        sanitizeSteps,
        repairs,
        repairAttempts,
        usedGenericScaffold,
        validation,
        noOp: true,
        failureMessage: FULL_REGEN_NO_OP_MESSAGE,
      }
    }
  }

  const implCheck = verifyImplementationCompleteness({
    content,
    before,
    objective,
    path,
    allowScaffold: allowScaffold,
  })
  if (!implCheck.ok) {
    sanitizeSteps.push('implementation_verify_rejected')
    return {
      ok: false,
      fullContent: null,
      summary: '',
      parseMode,
      sanitizeSteps,
      repairs,
      repairAttempts,
      usedGenericScaffold: false,
      validation,
      noOp: false,
      failureMessage: implCheck.failureMessage ?? MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
    }
  }

  return {
    ok: true,
    fullContent: content,
    summary: usedGenericScaffold
      ? GENERIC_SCAFFOLD_MESSAGE
      : initialParsed?.summary ?? 'Full component regeneration',
    parseMode,
    sanitizeSteps,
    repairs,
    repairAttempts,
    usedGenericScaffold,
    validation,
    noOp: false,
  }
}
