import type { StructuredDiagnostic } from '@/types/agent-run'
import type { TaskMemory } from '@/types/agent-run'
import {
  classifyTsRepairDiagnostic,
  normalizeTsErrorSignature,
  type RepairStrategyLevel,
} from '@/lib/agent/diagnostics/typescript-repair-strategy'
import {
  isRegenerationProhibited,
  recordRepairOutcome,
} from '@/lib/agent/diagnostics/repair-diagnostic-memory'

export type RepairSeverity = 'low' | 'high'

/** TS codes that must never trigger full file regeneration. */
const LOW_SEVERITY_CODES = new Set([
  'TS7006', // implicit any
  'TS6133', // unused
  'TS18048', // possibly undefined
  'TS6138', // unused import style
  'TS6192', // unused import
  'TS6196', // unused declaration
  'TS2304', // cannot find name (often missing import)
  'TS2305', // has no exported member
  'TS2614', // module has no default export
  'TS2322', // not assignable (often prop typing)
  'TS2339', // property does not exist
  'TS2345', // argument not assignable
  'TS7031', // binding element implicitly any
])

const HIGH_SEVERITY_CODES = new Set([
  'TS1005', // syntax
  'TS1128', // declaration expected
  'TS1381', // unterminated
  'TS17008', // jsx
  'TS2652', // merged declaration (often from bad regen)
  'TS2300', // duplicate identifier (can be low but regen makes worse)
])

const LOW_MESSAGE_PATTERNS = [
  /implicit(?:ly)?\s+has\s+an\s+['`]any['`]\s+type/i,
  /is possibly\s+'undefined'/i,
  /is declared but its value is never read/i,
  /unused/i,
  /Cannot find module/i,
  /has no exported member/i,
  /is not assignable to type/i,
  /Property\s+'.+'\s+does not exist/i,
  /JSX element type/i,
  /does not exist on type/i,
]

export function classifyDiagnosticSeverity(d: StructuredDiagnostic): RepairSeverity {
  const code = d.tsCode?.toUpperCase()
  if (code && HIGH_SEVERITY_CODES.has(code)) return 'high'
  if (code && LOW_SEVERITY_CODES.has(code)) return 'low'

  const m = d.message
  if (/parse error|syntax error|unterminated|Declaration or statement expected/i.test(m)) {
    return 'high'
  }
  if (LOW_MESSAGE_PATTERNS.some((re) => re.test(m))) return 'low'
  if (code?.startsWith('TS')) return 'low'
  return 'high'
}

export function analyzeDiagnosticsForRepair(diags: StructuredDiagnostic[]): {
  errorCount: number
  files: string[]
  allTypeScriptLevel: boolean
  allLowSeverity: boolean
  severities: RepairSeverity[]
} {
  const errors = diags.filter((d) => d.severity === 'error')
  const files = [...new Set(errors.map((d) => d.file).filter(Boolean) as string[])]
  const severities = errors.map(classifyDiagnosticSeverity)
  const allLowSeverity = errors.length > 0 && severities.every((s) => s === 'low')
  const allTypeScriptLevel = errors.every(
    (d) => Boolean(d.tsCode) || /TS\d+/i.test(d.message) || /error TS/i.test(d.raw)
  )
  return {
    errorCount: errors.length,
    files,
    allTypeScriptLevel,
    allLowSeverity,
    severities,
  }
}

/** Block full regeneration for small, localized TypeScript-only failures. */
export function shouldBlockFullRegeneration(
  diags: StructuredDiagnostic[],
  memory: TaskMemory
): boolean {
  if (isRegenerationProhibited(memory)) return true

  const { errorCount, files, allTypeScriptLevel, allLowSeverity } =
    analyzeDiagnosticsForRepair(diags)

  if (errorCount === 0) return false
  if (allLowSeverity) return true
  if (files.length === 1 && errorCount < 10 && allTypeScriptLevel) return true
  return false
}

export interface RepairScore {
  /** Higher = prefer targeted patch. */
  targetedPatchScore: number
  /** Higher = would allow regeneration (capped when blocked). */
  regenerationScore: number
  preferTargetedPatch: boolean
  reason: string
}

export function computeRepairScore(diags: StructuredDiagnostic[]): RepairScore {
  const { errorCount, allLowSeverity, allTypeScriptLevel, files } =
    analyzeDiagnosticsForRepair(diags)

  let targetedPatchScore = 0
  let regenerationScore = 0
  const reasons: string[] = []

  if (errorCount === 0) {
    return {
      targetedPatchScore: 0,
      regenerationScore: 0,
      preferTargetedPatch: true,
      reason: 'no errors',
    }
  }

  if (allLowSeverity) {
    targetedPatchScore += 50
    reasons.push('all low-severity TS issues')
  }

  if (allTypeScriptLevel) {
    targetedPatchScore += 20
    reasons.push('typecheck-level only')
  }

  if (files.length === 1) {
    targetedPatchScore += 15
    reasons.push('single file')
  }

  if (errorCount < 10) {
    targetedPatchScore += 10
    reasons.push(`few errors (${errorCount})`)
  }

  const hasLineNumbers = diags.some((d) => d.severity === 'error' && d.line != null)
  if (hasLineNumbers) {
    targetedPatchScore += 15
    reasons.push('line-accurate diagnostics')
  }

  const implicitAnyCount = diags.filter(
    (d) => d.tsCode === 'TS7006' || /implicit.*any/i.test(d.message)
  ).length
  if (implicitAnyCount > 0 && implicitAnyCount === errorCount) {
    targetedPatchScore += 25
    reasons.push('typing-only (implicit any)')
  }

  if (errorCount > 15) regenerationScore += 10
  if (!allLowSeverity) regenerationScore += 20

  const preferTargetedPatch = targetedPatchScore >= regenerationScore + 10 || allLowSeverity

  return {
    targetedPatchScore,
    regenerationScore,
    preferTargetedPatch,
    reason: reasons.join('; ') || 'default',
  }
}

export function selectRepairStrategy(opts: {
  diags: StructuredDiagnostic[]
  memory: TaskMemory
  current?: RepairStrategyLevel
}): RepairStrategyLevel {
  const { diags, memory, current = 'targeted_patch' } = opts

  if (shouldBlockFullRegeneration(diags, memory)) {
    return 'targeted_patch'
  }

  const score = computeRepairScore(diags)
  if (score.preferTargetedPatch) return 'targeted_patch'

  if (current === 'full_regeneration' && isRegenerationProhibited(memory)) {
    return 'targeted_patch'
  }

  return current
}

export function buildLineTargetedPatchBlock(diags: StructuredDiagnostic[]): string {
  const errors = diags
    .filter((d) => d.severity === 'error' && d.file && d.line != null)
    .slice(0, 8)

  if (!errors.length) return ''

  const lines = [
    'LINE-TARGETED PATCH MODE:',
    '- Patch ONLY a small window around each error line (±3 lines).',
    '- Use read_file, then edit_file with find+replace on the exact line cited.',
    '- Do NOT rewrite the component, change exports, or add duplicate declarations.',
    '',
    'Targets:',
  ]

  for (const d of errors) {
    const c = classifyTsRepairDiagnostic(d)
    const start = Math.max(1, (d.line ?? 1) - 3)
    const end = (d.line ?? 1) + 3
    lines.push(
      `- ${d.file}:${d.line}${d.column ? `:${d.column}` : ''} ${c.tsCode ? `[${c.tsCode}] ` : ''}(edit lines ${start}-${end} only)`,
      `  ${c.message.slice(0, 100)}`,
      `  Fix: ${c.hint}`
    )
  }

  return lines.join('\n')
}

export function buildRepairStrategyObjective(
  baseObjective: string,
  diags: StructuredDiagnostic[],
  memory: TaskMemory
): string {
  const strategy = selectRepairStrategy({ diags, memory })
  const blocked = shouldBlockFullRegeneration(diags, memory)
  const score = computeRepairScore(diags)
  const root = baseObjective
    .split('\n\nFix these errors:')[0]
    .split('\n\nTYPESCRIPT REPAIR')[0]
    .split('\n\nLINE-TARGETED')[0]
    .trim()

  const parts = [
    root,
    '',
    'TYPESCRIPT REPAIR (mandatory):',
    `- Selected strategy: ${strategy === 'targeted_patch' ? 'LINE-TARGETED PATCH ONLY' : strategy}`,
    blocked
      ? '- FULL FILE REGENERATION IS PROHIBITED for this run (localized TypeScript errors).'
      : '',
    `- Repair score: prefer targeted patch (${score.reason}).`,
    '',
    buildLineTargetedPatchBlock(diags),
  ].filter(Boolean)

  return parts.join('\n')
}

export function noteRepairOutcome(
  memory: TaskMemory,
  opts: {
    beforeDiags: StructuredDiagnostic[]
    afterDiags: StructuredDiagnostic[]
    strategy: RepairStrategyLevel
  }
): TaskMemory {
  const beforeCount = opts.beforeDiags.filter((d) => d.severity === 'error').length
  const afterCount = opts.afterDiags.filter((d) => d.severity === 'error').length
  const sig = normalizeTsErrorSignature(opts.beforeDiags)
  return recordRepairOutcome(memory, {
    signature: sig,
    strategy: opts.strategy,
    beforeErrorCount: beforeCount,
    afterErrorCount: afterCount,
  })
}

export function isFullRegenerationAllowed(
  diags: StructuredDiagnostic[],
  memory: TaskMemory,
  objective?: string
): boolean {
  if (/FULL FILE REGENERATION IS PROHIBITED/i.test(objective ?? '')) return false
  if (isRegenerationProhibited(memory)) return false
  if (shouldBlockFullRegeneration(diags, memory)) return false
  return true
}
