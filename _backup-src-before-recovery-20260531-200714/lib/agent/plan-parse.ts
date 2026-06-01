import type { AgentPlan, PlanFileClassification } from '@/types/agent'
import { parseClassificationFromPayload } from '@/lib/agent/plan-classification'
import { extractFirstJsonObject } from '@/lib/agent/json-extract'
import { filterEditablePaths } from '@/lib/agent/safety'
import { normalizeUserPrompt } from '@/lib/agent/user-prompt'

export interface PlanSchemaValidation {
  valid: boolean
  errors: string[]
  warnings: string[]
}

export interface PlanParseAttempt {
  plan: AgentPlan | null
  schema: PlanSchemaValidation
  extractErrors: string[]
  extractNotes: string[]
  repaired: boolean
}

export function validatePlanSchema(parsed: unknown): PlanSchemaValidation {
  const errors: string[] = []
  const warnings: string[] = []

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, errors: ['Root must be a JSON object'], warnings }
  }

  const o = parsed as Record<string, unknown>

  if (typeof o.summary !== 'string' || !o.summary.trim()) {
    errors.push('Missing or empty "summary" string')
  }
  if (!Array.isArray(o.steps)) {
    errors.push('Missing "steps" array')
  } else if (o.steps.length === 0) {
    errors.push('"steps" array is empty')
  } else {
    o.steps.forEach((step, i) => {
      if (typeof step === 'string') {
        if (!step.trim()) errors.push(`steps[${i}] is an empty string`)
        return
      }
      if (!step || typeof step !== 'object') {
        errors.push(`steps[${i}] is not a string or object`)
        return
      }
      const s = step as Record<string, unknown>
      const title = typeof s.title === 'string' ? s.title.trim() : ''
      const description = typeof s.description === 'string' ? s.description.trim() : ''
      if (!title && !description) {
        errors.push(`steps[${i}] missing non-empty title or description`)
      }
    })
  }

  if (o.filesLikelyChanged != null && !Array.isArray(o.filesLikelyChanged)) {
    errors.push('"filesLikelyChanged" must be an array when present')
  }

  if (o.risks != null && !Array.isArray(o.risks)) {
    errors.push('"risks" must be an array when present')
  }

  return { valid: errors.length === 0, errors, warnings }
}

function normalizePlanPayload(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data }
  if (typeof out.summary === 'string') {
    out.summary = out.summary.trim()
  }
  if (Array.isArray(out.steps)) {
    out.steps = out.steps.map((step, i) => {
      if (typeof step === 'string') {
        const text = step.trim()
        return text
          ? { order: i + 1, title: text, description: text, files: [] as string[] }
          : step
      }
      return step
    })
  }
  return out
}

export function buildFallbackPlanFromTask(task: string): AgentPlan {
  const trimmed = normalizeUserPrompt(task)
  const summary = trimmed.slice(0, 240) || 'Implement the requested change'
  const body = trimmed || summary
  return {
    summary,
    steps: [
      { order: 1, title: 'Review scope', description: body, files: [] },
      { order: 2, title: 'Apply changes', description: body, files: [] },
    ],
    filesLikelyChanged: [],
    risks: ['Fallback plan: model response was not valid plan JSON.'],
    approvalQuestion: 'Approve this fallback plan to generate code patches?',
  }
}

function classificationFromPayload(
  data: Record<string, unknown>,
  parsed: AgentPlan
): PlanFileClassification | undefined {
  const explicit = parseClassificationFromPayload(data)
  const hasExplicit =
    explicit.readExistingFiles.length > 0 ||
    explicit.editExistingFiles.length > 0 ||
    explicit.createNewFiles.length > 0
  if (hasExplicit) return explicit
  if (parsed.fileClassification) return parsed.fileClassification
  return undefined
}

function agentPlanFromNormalizedPayload(
  parsed: AgentPlan,
  raw?: Record<string, unknown>
): AgentPlan {
  const plan: AgentPlan = {
    summary: parsed.summary.trim(),
    steps: parsed.steps.map((s, i) => ({
      order: s.order ?? i + 1,
      title: (s.title ?? `Step ${i + 1}`).trim() || `Step ${i + 1}`,
      description: (s.description ?? '').trim(),
      files: filterEditablePaths(s.files ?? []),
    })),
    filesLikelyChanged: (parsed.filesLikelyChanged ?? []).map((f) => ({
      path: f.path,
      reason: f.reason ?? '',
      risk: f.risk === 'high' || f.risk === 'medium' ? f.risk : 'low',
      newFile: f.newFile === true,
    })),
    risks: parsed.risks ?? [],
    approvalQuestion:
      parsed.approvalQuestion ?? 'Approve this plan to generate code patches?',
  }
  if (raw) {
    const cls = classificationFromPayload(raw, parsed)
    if (cls) plan.fileClassification = cls
  }
  return plan
}

export function parseAgentPlanFromResponse(
  raw: string,
  options?: { repair?: boolean }
): PlanParseAttempt {
  const extracted = extractFirstJsonObject<Record<string, unknown>>(raw, {
    repair: options?.repair ?? false,
  })
  const normalized =
    extracted.data && typeof extracted.data === 'object' && !Array.isArray(extracted.data)
      ? normalizePlanPayload(extracted.data)
      : extracted.data
  const schema = validatePlanSchema(normalized)

  if (!normalized || !schema.valid) {
    return {
      plan: null,
      schema,
      extractErrors: extracted.errors,
      extractNotes: extracted.notes,
      repaired: extracted.repaired,
    }
  }

  const parsed = normalized as unknown as AgentPlan
  const plan = agentPlanFromNormalizedPayload(parsed, normalized)

  return {
    plan,
    schema,
    extractErrors: extracted.errors,
    extractNotes: extracted.notes,
    repaired: extracted.repaired,
  }
}

export const PLAN_JSON_STRICT_REMINDER = `Return ONLY valid JSON. No prose. No markdown. No code fences.
Start with { and end with }. Match the plan schema exactly.`

export class PlanJsonParseError extends Error {
  readonly schemaErrors: string[]
  readonly extractErrors: string[]
  readonly rawResponse: string

  constructor(
    message: string,
    opts: { schemaErrors: string[]; extractErrors: string[]; rawResponse: string }
  ) {
    super(message)
    this.name = 'PlanJsonParseError'
    this.schemaErrors = opts.schemaErrors
    this.extractErrors = opts.extractErrors
    this.rawResponse = opts.rawResponse
  }
}
