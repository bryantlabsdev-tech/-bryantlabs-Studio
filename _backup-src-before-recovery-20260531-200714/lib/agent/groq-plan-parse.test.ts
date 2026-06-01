import { describe, expect, it } from 'vitest'
import {
  GROQ_PLAN_PARSE_FAILURE_HEADLINE,
  normalizeGroqPlannerResponse,
  parseAgentPlanFromGroqResponse,
} from '@/lib/agent/groq-plan-parse'
import { extractFirstJsonObject } from '@/lib/agent/json-extract'

describe('groq-plan-parse', () => {
  it('normalizes double-open markdown fences from Groq', () => {
    const raw = '```json\n```json\n{ "steps": [], "summary": "Plan" }\n'
    const normalized = normalizeGroqPlannerResponse(raw)
    expect(normalized).toBe('{ "steps": [], "summary": "Plan" }')
  })

  it('extracts first JSON object from Groq-style fenced output', () => {
    const raw = '```json\n```json\n{ "steps": [], "summary": "Plan" }\n'
    const normalized = normalizeGroqPlannerResponse(raw)
    const { data } = extractFirstJsonObject<{ steps: unknown[]; summary: string }>(normalized, {
      repair: true,
    })
    expect(data?.summary).toBe('Plan')
    expect(data?.steps).toEqual([])
  })

  it('parses full plan after Groq fence normalization', () => {
    const raw = `\`\`\`json
\`\`\`json
{
  "summary": "Update counter",
  "steps": [{ "order": 1, "title": "Edit", "description": "x", "files": [] }],
  "filesLikelyChanged": [],
  "risks": []
}
\`\`\``
    const result = parseAgentPlanFromGroqResponse(raw, { repair: true })
    expect(result.plan?.summary).toBe('Update counter')
    expect(result.schema.valid).toBe(true)
  })

  it('exports Groq failure headline', () => {
    expect(GROQ_PLAN_PARSE_FAILURE_HEADLINE).toContain('non-JSON')
  })
})
