import type { AgentPlan, PlanFileClassification } from '@/types/agent'
import { parseClassificationFromPayload } from '@/lib/agent/plan-classification'
import { extractFirstJsonObject } from '@/lib/agent/json-extract'
import {
  parseAgentPlanFromResponse,
  validatePlanSchema,
  type PlanParseAttempt,
} from '@/lib/agent/plan-parse'
import { filterEditablePaths } from '@/lib/agent/safety'

export const GROQ_PLAN_SYSTEM_JSON_RULES = `CRITICAL — Groq planner output rules:
Return ONLY valid JSON. No markdown. No prose. No code fences.
Do not wrap the response in \`\`\`json or \`\`\`.
Root must be a single JSON object matching the plan schema.
Start with { and end with }.`

export const GROQ_PLAN_JSON_STRICT_REMINDER = `GROQ CORRECTION — your last reply was not parseable plan JSON.
Return ONLY valid JSON. No markdown. No prose. No code fences.
Root must be a JSON object with summary, steps, filesLikelyChanged, risks, and approvalQuestion.
Start with { and end with }.`

export const GROQ_PLAN_PARSE_FAILURE_HEADLINE = 'Groq returned non-JSON planner output'

/** Strip broken/nested markdown fences common in Groq planner replies. */
export function normalizeGroqPlannerResponse(raw: string): string {
  let s = raw.replace(/^\uFEFF/, '').trim()

  for (let i = 0; i < 8; i++) {
    const wrapped = s.match(/^```(?:json)?\s*([\s\S]*?)```\s*$/i)
    if (wrapped?.[1]) {
      s = wrapped[1].trim()
      continue
    }
    break
  }

  s = s
    .split('\n')
    .filter((line) => !/^```(?:json)?\s*$/i.test(line.trim()))
    .join('\n')
    .trim()

  s = s.replace(/^[^{[]*?(?=[{[])/s, '').trim()
  return s
}

function planFromParsed(parsed: AgentPlan, raw?: Record<string, unknown>): AgentPlan {
  let fileClassification: PlanFileClassification | undefined = parsed.fileClassification
  if (raw) {
    const explicit = parseClassificationFromPayload(raw)
    if (
      explicit.readExistingFiles.length ||
      explicit.editExistingFiles.length ||
      explicit.createNewFiles.length
    ) {
      fileClassification = explicit
    }
  }
  return {
    summary: parsed.summary,
    steps: parsed.steps.map((s, i) => ({
      order: s.order ?? i + 1,
      title: s.title ?? `Step ${i + 1}`,
      description: s.description ?? '',
      files: filterEditablePaths(s.files ?? []),
    })),
    filesLikelyChanged: (parsed.filesLikelyChanged ?? []).map((f) => ({
      path: f.path,
      reason: f.reason ?? '',
      risk: f.risk === 'high' || f.risk === 'medium' ? f.risk : 'low',
      newFile: f.newFile === true,
    })),
    fileClassification,
    risks: parsed.risks ?? [],
    approvalQuestion:
      parsed.approvalQuestion ?? 'Approve this plan to generate code patches?',
  }
}

/** Groq-specific plan parse: normalize fences/prose, extract, repair, validate. */
export function parseAgentPlanFromGroqResponse(
  raw: string,
  options?: { repair?: boolean }
): PlanParseAttempt {
  const repair = options?.repair ?? false
  const normalized = normalizeGroqPlannerResponse(raw)
  const notes: string[] = []
  if (normalized !== raw.trim()) {
    notes.push('Groq response normalized (fences/prose stripped)')
  }

  const trySources = normalized !== raw.trim() ? [normalized, raw] : [raw, normalized]
  const seen = new Set<string>()

  for (const source of trySources) {
    if (seen.has(source)) continue
    seen.add(source)

    const extracted = extractFirstJsonObject<AgentPlan>(source, { repair })
    const schema = validatePlanSchema(extracted.data)
    const extractNotes = [...notes, ...extracted.notes]

    if (extracted.data && schema.valid) {
      return {
        plan: planFromParsed(
          extracted.data,
          extracted.data as unknown as Record<string, unknown>
        ),
        schema,
        extractErrors: extracted.errors,
        extractNotes,
        repaired: extracted.repaired || repair,
      }
    }

    if (extracted.data && !schema.valid) {
      return {
        plan: null,
        schema,
        extractErrors: extracted.errors,
        extractNotes,
        repaired: extracted.repaired,
      }
    }
  }

  const fallback = parseAgentPlanFromResponse(raw, { repair })
  return {
    ...fallback,
    extractNotes: [...notes, ...fallback.extractNotes],
  }
}
