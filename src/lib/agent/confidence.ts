import type {
  AgentPatch,
  AgentPlan,
  LogicBasis,
  PatchConfidence,
  PatchSafetyLabel,
  RiskLevel,
} from '@/types/agent'

const UNKNOWN_CONFIDENCE_FALLBACK = {
  label: 'Unknown',
  score: 0,
  tone: 'neutral',
} as const

const UI_PATH_RE =
  /(?:^|\/)(components?|ui|pages?|app|views?|screens?|layouts?|styles?)(?:\/|$)/i
const LOGIC_PATH_RE = /(?:^|\/)(lib|utils?|hooks?|services?|api|store|state|reducers?)(?:\/|$)/i

const TEXT_CHANGE_RE =
  /\b(label|title|heading|placeholder|alt=|aria-label|button|text|copy|description|subtitle|caption|tooltip)\b/i
const UI_CHANGE_RE =
  /\b(className|class=|style=|jsx|tsx|<[A-Z][a-zA-Z]*|return\s*\(|export\s+default\s+function)\b/
const STATE_RE =
  /\b(useState|useReducer|useContext|createContext|zustand|redux|dispatch|setState|useStore|atom\(|jotai|recoil)\b/
const LOGIC_RE =
  /\b(useEffect|useMemo|useCallback|async\s+function|await\s+|if\s*\(|switch\s*\(|\.map\(|\.filter\(|throw\s+new)/
const REFACTOR_RE =
  /\b(export\s+(const|function|class)|import\s+.*from|interface\s+\w+|type\s+\w+\s*=|refactor|rename)\b/

function planRiskForPath(plan: AgentPlan, path: string): RiskLevel | null {
  const norm = path.replace(/\\/g, '/')
  const hit = plan.filesLikelyChanged.find(
    (f) => f.path === path || f.path.replace(/\\/g, '/') === norm
  )
  return hit?.risk ?? null
}

function fileInPlan(plan: AgentPlan, path: string): boolean {
  const norm = path.replace(/\\/g, '/')
  if (plan.filesLikelyChanged.some((f) => f.path.replace(/\\/g, '/') === norm)) return true
  return plan.steps.some((s) => s.files.some((f) => f.replace(/\\/g, '/') === norm))
}

function diffRatio(before: string, after: string): number {
  const bLines = before.split('\n').length || 1
  const max = Math.max(bLines, after.split('\n').length, 1)
  let changed = 0
  const lines = max
  const b = before.split('\n')
  const a = after.split('\n')
  for (let i = 0; i < lines; i++) {
    if ((b[i] ?? '') !== (a[i] ?? '')) changed++
  }
  return changed / max
}

function analyzeChangeText(patch: AgentPatch): string {
  const parts = [patch.summary, patch.find ?? '', patch.replace ?? '']
  if (patch.beforeContent && patch.content) {
    const b = patch.beforeContent
    const a = patch.content
    if (a.length < b.length + 500) {
      let i = 0
      let j = 0
      while (i < b.length && j < a.length && b[i] === a[j]) {
        i++
        j++
      }
      let bi = b.length - 1
      let aj = a.length - 1
      while (bi >= i && aj >= j && b[bi] === a[aj]) {
        bi--
        aj--
      }
      parts.push(b.slice(i, bi + 1), a.slice(j, aj + 1))
    }
  }
  return parts.join('\n')
}

function classifyLabel(
  patch: AgentPatch,
  planRisk: RiskLevel | null,
  changeText: string,
  ratio: number
): PatchSafetyLabel {
  const meta = patch.astMeta
  if (patch.kind === 'ast' && meta && meta.minimalEditScore >= 70 && meta.parseValid) {
    if (meta.targetKind === 'jsx' || UI_PATH_RE.test(patch.path)) return 'SAFE UI CHANGE'
    if (meta.targetKind === 'import') return 'MODERATE LOGIC CHANGE'
    return 'SAFE TEXT CHANGE'
  }

  if (patch.action === 'delete' || (patch.kind === 'full_file' && ratio > 0.55)) {
    return 'HIGH-RISK REFACTOR'
  }
  if (patch.action === 'create' && (patch.content.length > 2000 || REFACTOR_RE.test(patch.content))) {
    return 'HIGH-RISK REFACTOR'
  }
  if (STATE_RE.test(changeText) || /store|reducer|context/i.test(patch.path)) {
    return 'HIGH-RISK STATE CHANGE'
  }
  if (planRisk === 'high') return 'HIGH-RISK STATE CHANGE'

  if (
    LOGIC_RE.test(changeText) ||
    LOGIC_PATH_RE.test(patch.path) ||
    planRisk === 'medium' ||
    patch.kind === 'full_file'
  ) {
    return 'MODERATE LOGIC CHANGE'
  }

  if (
    patch.kind === 'find_replace' &&
    (TEXT_CHANGE_RE.test(changeText) || /^["'`][^"'`]{1,80}["'`]$/.test(patch.replace?.trim() ?? ''))
  ) {
    return 'SAFE TEXT CHANGE'
  }

  if (UI_PATH_RE.test(patch.path) || UI_CHANGE_RE.test(changeText)) {
    return 'SAFE UI CHANGE'
  }

  if (patch.kind === 'find_replace' && ratio < 0.08) return 'SAFE TEXT CHANGE'
  return 'MODERATE LOGIC CHANGE'
}

function deriveLogicBasis(
  patch: AgentPatch,
  plan: AgentPlan,
  inPlan: boolean,
  fileVerified: boolean
): { basis: LogicBasis; verified: string[]; inferred: string[] } {
  const verified: string[] = []
  const inferred: string[] = []

  if (fileVerified && patch.beforeContent != null) {
    verified.push('File content loaded from repo index')
  } else {
    inferred.push('File not verified against repo index')
  }

  if (patch.kind === 'ast' && patch.astMeta?.parseValid) {
    verified.push('AST parse validation passed after edit')
    if (patch.astMeta.targetSymbol) {
      verified.push(`Targeted symbol: ${patch.astMeta.targetSymbol}`)
    }
  }

  if (patch.kind === 'find_replace' && patch.find && patch.beforeContent?.includes(patch.find)) {
    verified.push('find string matched indexed file exactly')
  } else if (patch.kind === 'find_replace') {
    inferred.push('find/replace could not be fully verified')
  }

  if (patch.kind === 'full_file') {
    inferred.push('Full-file replacement — broader change than targeted edit')
  }
  if (patch.astMeta?.requiresConfirmation) {
    inferred.push('Patch flagged for explicit confirmation')
  }
  if (patch.action === 'create') {
    inferred.push('New file — structure inferred from model, not from existing repo file')
  }
  if (patch.action === 'delete') {
    verified.push('Delete targets indexed file path')
  }

  if (inPlan) {
    verified.push('File listed in approved agent plan')
    const planFile = plan.filesLikelyChanged.find(
      (f) => f.path.replace(/\\/g, '/') === patch.path.replace(/\\/g, '/')
    )
    if (planFile?.pathConfidence === 'VERIFIED PATH') {
      verified.push('Plan path verified against repo index')
    } else if (planFile?.pathConfidence === 'INFERRED PATH') {
      inferred.push(
        planFile.originalPath
          ? `Plan path inferred from ${planFile.originalPath}`
          : 'Plan path inferred from similar indexed path'
      )
    }
  } else {
    inferred.push('File not explicitly listed in plan steps')
  }

  if (patch.uncertain || patch.validationNote) {
    inferred.push(patch.validationNote ?? 'Patch flagged uncertain during validation')
  }

  let basis: LogicBasis = 'verified'
  if (verified.length > 0 && inferred.length > 0) basis = 'mixed'
  else if (inferred.length > 0 && verified.length === 0) basis = 'inferred'
  else if (inferred.length >= verified.length && inferred.length > 1) basis = 'mixed'
  else if (inferred.length > 0) basis = 'mixed'

  return { basis, verified, inferred }
}

function labelBaseScore(label: PatchSafetyLabel): number {
  switch (label) {
    case 'Unknown':
      return 0
    case 'SAFE TEXT CHANGE':
      return 92
    case 'SAFE UI CHANGE':
      return 88
    case 'MODERATE LOGIC CHANGE':
      return 68
    case 'HIGH-RISK STATE CHANGE':
      return 42
    case 'HIGH-RISK REFACTOR':
      return 28
  }
}

function buildExplanation(
  score: number,
  label: PatchSafetyLabel,
  reasons: string[]
): string {
  const level = score >= 80 ? 'High' : score >= 55 ? 'Moderate' : 'Low'
  const headline = `${level} confidence (${score}/100) — ${label}.`
  const detail = reasons.length ? ` ${reasons.slice(0, 4).join(' ')}` : ''
  return headline + detail
}

export function scorePatchConfidence(patch: AgentPatch, plan: AgentPlan): PatchConfidence {
  const planRisk = planRiskForPath(plan, patch.path)
  const inPlan = fileInPlan(plan, patch.path)
  const fileVerified = patch.beforeContent != null || patch.action === 'create'
  const before = patch.beforeContent ?? ''
  const after = patch.action === 'delete' ? '' : patch.content
  const ratio = before ? diffRatio(before, after) : patch.action === 'create' ? 1 : 0
  const changeText = analyzeChangeText(patch)

  const label = classifyLabel(patch, planRisk, changeText, ratio)
  let score = labelBaseScore(label)
  const reasons: string[] = []

  const meta = patch.astMeta
  if (patch.kind === 'ast' && meta) {
    score += Math.round(meta.minimalEditScore / 8)
    reasons.push(
      `AST-targeted ${meta.targetKind ?? 'edit'} (${meta.linesChanged}/${meta.linesTotal} lines).`
    )
    if (meta.parseValid) score += 8
    else score -= 20
    if (meta.requiresConfirmation) score -= 15
  }
  if (patch.kind === 'find_replace' && !patch.uncertain) {
    score += 6
    reasons.push('Targeted find/replace validated against indexed file.')
  }
  if (patch.kind === 'line_range') {
    score += 4
    reasons.push('Line-range surgical edit.')
  }
  if (patch.kind === 'full_file') {
    score -= 28
    reasons.push('Full-file patch — review entire file diff.')
  }
  if (meta && meta.minimalEditScore >= 80) {
    score += 10
    reasons.push(`High minimal-edit score (${meta.minimalEditScore}).`)
  }
  if (meta && meta.minimalEditScore < 30) {
    score -= 15
    reasons.push('Large change footprint.')
  }
  if (patch.validationNote) {
    score -= 12
    reasons.push(patch.validationNote)
  }
  if (patch.uncertain) {
    score -= 22
    reasons.push('Marked uncertain by validator.')
  }
  if (!inPlan) {
    score -= 14
    reasons.push('File was not explicitly listed in the approved plan.')
  }
  if (planRisk === 'high') {
    score -= 20
    reasons.push('Plan marked this file as high risk.')
  } else if (planRisk === 'medium') {
    score -= 10
    reasons.push('Plan marked this file as medium risk.')
  }
  if (ratio > 0.45 && patch.action === 'update') {
    score -= 16
    reasons.push(`Large diff (~${Math.round(ratio * 100)}% of lines touched).`)
  }
  if (patch.action === 'delete') {
    score -= 25
    reasons.push('Deletes are hard to undo without backup.')
  }
  if (STATE_RE.test(changeText)) {
    score -= 15
    reasons.push('Diff touches state management patterns.')
  }
  if (REFACTOR_RE.test(changeText) && patch.kind === 'full_file') {
    score -= 10
    reasons.push('Looks like structural/import refactor.')
  }
  if (label === 'SAFE TEXT CHANGE' || label === 'SAFE UI CHANGE') {
    reasons.push('Small, localized change suitable for quick review.')
  }

  score = Math.max(0, Math.min(100, Math.round(score)))

  const { basis, verified, inferred } = deriveLogicBasis(patch, plan, inPlan, fileVerified)

  const explanation = buildExplanation(score, label, reasons)

  return {
    score,
    label,
    explanation,
    reasons,
    fileVerified,
    logicBasis: basis,
    verifiedAspects: verified,
    inferredAspects: inferred,
    isUncertainFile: patch.uncertain || score < 55 || basis === 'inferred',
  }
}

export function scorePatchesConfidence(
  patches: AgentPatch[],
  plan: AgentPlan
): AgentPatch[] {
  return patches.map((p) => {
    const confidence = scorePatchConfidence(p, plan)
    return {
      ...p,
      confidence,
      uncertain: p.uncertain || confidence.isUncertainFile,
    }
  })
}

export function summarizePatchConfidence(patches: AgentPatch[]): {
  averageScore: number
  minScore: number
  uncertainFiles: string[]
  labels: PatchSafetyLabel[]
} {
  if (patches.length === 0) {
    return { averageScore: 0, minScore: 0, uncertainFiles: [], labels: [] }
  }
  const scores = patches.map((p) => p.confidence?.score ?? 0)
  const uncertainFiles = patches
    .filter((p) => p.confidence?.isUncertainFile)
    .map((p) => p.path || '(unknown path)')
  const labels = patches.map((p) => summaryPathConfidence(p.confidence).label as PatchSafetyLabel)
  return {
    averageScore: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
    minScore: Math.min(...scores),
    uncertainFiles: [...new Set(uncertainFiles)],
    labels: [...new Set(labels)],
  }
}

/**
 * Null-safe confidence summary for review UI.
 * Confidence is metadata and must never block execution.
 */
export function summaryPathConfidence(confidence?: PatchConfidence | null): {
  label: PatchSafetyLabel | 'Unknown'
  score: number
  tone: 'positive' | 'neutral' | 'caution'
} {
  if (!confidence) return UNKNOWN_CONFIDENCE_FALLBACK
  const tone = confidence.score >= 80 ? 'positive' : confidence.score >= 50 ? 'neutral' : 'caution'
  return {
    label: confidence.label ?? 'Unknown',
    score: confidence.score ?? 0,
    tone,
  }
}

export function labelColor(label: PatchSafetyLabel): string {
  switch (label) {
    case 'Unknown':
      return 'text-bl-muted border-bl-border/40 bg-bl-surface/20'
    case 'SAFE TEXT CHANGE':
    case 'SAFE UI CHANGE':
      return 'text-bl-success border-bl-success/40 bg-bl-success/10'
    case 'MODERATE LOGIC CHANGE':
      return 'text-bl-accent border-bl-accent/40 bg-bl-accent/10'
    case 'HIGH-RISK STATE CHANGE':
      return 'text-bl-warning border-bl-warning/40 bg-bl-warning/10'
    case 'HIGH-RISK REFACTOR':
      return 'text-bl-danger border-bl-danger/40 bg-bl-danger/10'
  }
}
