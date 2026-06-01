import type { FileEditPolicyResolution } from '@/lib/agent/edit-policy-resolver'
import {
  suggestTs2322Patch,
  parseTs2322Types,
} from '@/lib/agent/diagnostics/ts2322-surgical'
import type { PatchValidationDetail } from '@/lib/agent/patch-validate'
import type { PatchBuildFailureDetails } from '@/lib/agent/surgical-patch-build'

/** Targeted build/error repair — find+replace only (no fullContent). */
export function requiresTargetedSurgicalOnlyEdit(
  policy: FileEditPolicyResolution | undefined | null,
  isTargetedRepair: boolean
): boolean {
  return isTargetedRepair && policy?.selectedPolicy === 'surgicalRequired'
}

export function stripTargetedSurgicalEditArgs(
  args: Record<string, unknown>
): Record<string, unknown> {
  const out = { ...args }
  delete out.fullContent
  delete out.content
  delete out.allowFullRewrite
  return out
}

const PARAM_IMPLICIT = /Parameter\s+'(\w+)'\s+implicitly has an 'any' type/i

export interface TargetedTsRepairRetryOptions {
  line?: number
  tsCode?: string
  variableName?: string
  parameterName?: string
  message?: string
}

/** Single retry prompt for targeted TypeScript repair (no broad UI / fullContent hints). */
export function buildTargetedTsRepairRetryPrompt(
  opts: TargetedTsRepairRetryOptions = {}
): string {
  const line = opts.line ?? 0
  const tsCode = opts.tsCode?.toUpperCase()
  const message = opts.message ?? ''
  const lineHint = line > 0 ? `around line ${line}` : 'at the cited error line'

  let fixLine: string
  if (
    tsCode === 'TS7006' ||
    PARAM_IMPLICIT.test(message) ||
    /implicit(?:ly)?\s+has\s+an\s+['`]any['`]\s+type/i.test(message)
  ) {
    fixLine =
      'Add explicit parameter types to the named parameters. Use find+replace only. Do not change logic.'
  } else if (tsCode === 'TS2454' || /used before being assigned/i.test(message)) {
    const varName = opts.variableName ?? 'result'
    fixLine = `Fix TS2454 by ensuring ${varName} is assigned before use.`
  } else if (tsCode === 'TS2872') {
    fixLine = `Fix TS2872 on the cited line (e.g. replace always-truthy || with ??).`
  } else if (tsCode === 'TS2322' || tsCode === 'TS2345') {
    const types = parseTs2322Types(message)
    fixLine =
      types.sourceType && types.targetType
        ? `Fix ${tsCode}: ${types.sourceType} is not assignable to ${types.targetType}. Calculator display state should be string; wrap numbers with String(...) for setDisplay.`
        : `Fix ${tsCode} on the cited line — align display state types (prefer string).`
  } else if (tsCode) {
    fixLine = `Fix ${tsCode} on the cited line with the smallest surgical patch.`
  } else {
    fixLine =
      'Fix the cited TypeScript error on the smallest code block. Use find+replace only. Do not change unrelated logic.'
  }

  return [
    'Targeted TypeScript repair.',
    'Use find + replace + summary.',
    'Do not use fullContent.',
    `Patch the smallest code block ${lineHint}.`,
    fixLine,
  ].join('\n')
}

export function parseTargetedRepairContext(objective?: string): {
  tsCode?: string
  line?: number
  variableName?: string
  parameterName?: string
  message?: string
} {
  const parsedDiag = objective?.match(
    /-?\s*(\S+):(\d+)\s+\[(TS\d{4})\]\s+(.+?)(?:\n|$)/
  )
  if (parsedDiag) {
    const line = Number(parsedDiag[2])
    const tsCode = parsedDiag[3].toUpperCase()
    const message = parsedDiag[4].trim()
    const parameterName = message.match(PARAM_IMPLICIT)?.[1]
    const variableName = message.match(
      /Variable\s+'(\w+)'\s+is used before being assigned/i
    )?.[1]
    return { tsCode, line, variableName, parameterName, message }
  }

  const tsCode = objective?.match(/\b(TS\d{4})\b/i)?.[1]?.toUpperCase()
  const lineMatch =
    objective?.match(/line\s+(\d+)/i) ??
    objective?.match(/\.(?:tsx|ts|jsx|js):(\d+)\b/i)
  const line = lineMatch ? Number(lineMatch[1]) : undefined
  const parameterName = objective?.match(PARAM_IMPLICIT)?.[1]
  const variableName = objective?.match(
    /Variable\s+'(\w+)'\s+is used before being assigned/i
  )?.[1]
  const message =
    objective
      ?.split('\n')
      .find((l) => PARAM_IMPLICIT.test(l) || /used before being assigned/i.test(l))
      ?.trim() ?? undefined
  return { tsCode, line, variableName, parameterName, message }
}

export interface TargetedTsValidationFailureOptions {
  path: string
  details: PatchValidationDetail[]
  beforeContent: string
  find?: string
  replace?: string
  objective?: string
  patchBuildFailure?: PatchBuildFailureDetails
  tscAfterPatch?: string[]
  targetedFindMissCount?: number
}

/** Detailed failure output when targeted TS surgical patch validation or apply fails. */
export function buildTargetedTsValidationFailureMessage(
  opts: TargetedTsValidationFailureOptions
): string {
  const ctx = parseTargetedRepairContext(opts.objective)
  const find = opts.find?.trim() ?? ''
  const replace = opts.replace?.trim() ?? ''
  const findMatched = find.length > 0 && opts.beforeContent.includes(find)
  const replacementParsed = replace.length > 0
  const missCount = opts.targetedFindMissCount ?? 0

  if (
    shouldAbortTargetedTs2322FindLoop({
      tsCode: ctx.tsCode,
      findMatched,
      failureCount: missCount,
    })
  ) {
    const previewLine = ctx.line ?? opts.details.find((d) => d.line != null)?.line
    const lineText =
      previewLine != null && previewLine > 0
        ? opts.beforeContent.split('\n')[previewLine - 1]
        : undefined
    return buildTargetedRepairNoMatchingFindError({
      path: opts.path,
      objective: opts.objective,
      tsCode: ctx.tsCode,
      line: previewLine ?? ctx.line,
      lineText,
      failureCount: missCount,
    })
  }

  const lines: string[] = [
    'TARGETED TYPESCRIPT REPAIR FAILED',
    `file: ${opts.path}`,
    `tsCode: ${ctx.tsCode ?? 'unknown'}`,
    `findMatched: ${findMatched}`,
    `replacementParsed: ${replacementParsed}`,
  ]

  if (opts.patchBuildFailure) {
    lines.push(
      `patchBuildRule: ${opts.patchBuildFailure.lastError ?? 'patch_build_failed'}`,
      `strategiesAttempted: ${opts.patchBuildFailure.strategiesAttempted.join(', ') || 'none'}`
    )
  }

  if (opts.details.length) {
    lines.push('', 'validationRules:')
    for (const d of opts.details) {
      const loc = d.line != null ? ` (line ${d.line})` : ''
      lines.push(`- [${d.code}] ${d.message}${loc}`)
    }
  } else if (!findMatched && find) {
    lines.push('', 'validationRules:', '- [find_not_found] find string not in file — copy exact text from read_file')
  }

  const previewLine = ctx.line ?? opts.details.find((d) => d.line != null)?.line
  if (previewLine != null && previewLine > 0) {
    const beforeLines = opts.beforeContent.split('\n')
    lines.push('', `errorLineBefore: ${beforeLines[previewLine - 1]?.trim() ?? ''}`)
    if (findMatched && replace) {
      const afterLine = opts.beforeContent
        .replace(find, replace)
        .split('\n')[previewLine - 1]
      lines.push(`patchedLinePreview: ${afterLine?.trim() ?? ''}`)
    }
  }

  if (opts.tscAfterPatch?.length) {
    lines.push('', 'tscAfterPatch:')
    for (const err of opts.tscAfterPatch.slice(0, 10)) {
      lines.push(`- ${err}`)
    }
  }

  lines.push(
    '',
    buildTargetedTsRepairRetryPrompt({
      line: ctx.line,
      tsCode: ctx.tsCode,
      variableName: ctx.variableName,
      parameterName: ctx.parameterName,
      message: ctx.message,
    })
  )

  return lines.join('\n')
}

export function isTargetedTs7006Repair(objective?: string, tsCode?: string): boolean {
  const code = tsCode?.toUpperCase() ?? parseTargetedRepairContext(objective).tsCode
  if (code === 'TS7006') return true
  return /\[TS7006\]/i.test(objective ?? '') || PARAM_IMPLICIT.test(objective ?? '')
}

const TYPE_NOT_ASSIGNABLE = /is not assignable to type/i

export function isTargetedTs2322Repair(objective?: string, tsCode?: string): boolean {
  const code = tsCode?.toUpperCase() ?? parseTargetedRepairContext(objective).tsCode
  if (code === 'TS2322' || code === 'TS2345') return true
  return (
    /\[(TS2322|TS2345)\]/i.test(objective ?? '') ||
    TYPE_NOT_ASSIGNABLE.test(objective ?? '')
  )
}

export function targetedTs2322FailureSignature(
  objective?: string,
  tsCode?: string,
  line?: number
): string {
  const ctx = parseTargetedRepairContext(objective)
  const types = parseTs2322Types(ctx.message ?? '')
  return `${tsCode ?? ctx.tsCode ?? 'TS2322'}:${line ?? ctx.line ?? 0}:${types.sourceType ?? ''}:${types.targetType ?? ''}`
}

export function buildTargetedRepairNoMatchingFindError(opts: {
  path: string
  objective?: string
  tsCode?: string
  line?: number
  lineText?: string
  failureCount: number
  suggestedPatch?: string
}): string {
  const ctx = parseTargetedRepairContext(opts.objective)
  const types = parseTs2322Types(ctx.message ?? '')
  const suggestion =
    opts.suggestedPatch ??
    suggestTs2322Patch({
      line: opts.line,
      message: '',
      lineText: opts.lineText,
      sourceType: types.sourceType,
      targetType: types.targetType,
    })

  return [
    'TARGETED REPAIR STOPPED: targeted_repair_no_matching_find',
    `file: ${opts.path}`,
    `tsCode: ${opts.tsCode ?? 'TS2322'}`,
    `line: ${opts.line ?? '?'}`,
    `attempts: ${opts.failureCount}`,
    opts.lineText ? `errorLine: ${opts.lineText.trim()}` : '',
    `suggestedPatch: ${suggestion}`,
    '',
    'Deterministic TS2322 repair could not match the cited line. Apply the suggested patch manually or fix the state type on the display useState line.',
  ]
    .filter(Boolean)
    .join('\n')
}

export function shouldAbortTargetedTs2322FindLoop(opts: {
  tsCode?: string
  findMatched: boolean
  failureCount: number
}): boolean {
  if (opts.findMatched) return false
  const code = opts.tsCode?.toUpperCase()
  if (code !== 'TS2322' && code !== 'TS2345') return false
  return opts.failureCount >= 3
}
