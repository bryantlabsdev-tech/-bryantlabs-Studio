import { describe, expect, it } from 'vitest'
import {
  buildFallbackPlanFromTask,
  parseAgentPlanFromResponse,
  validatePlanSchema,
  PLAN_JSON_STRICT_REMINDER,
} from '@/lib/agent/plan-parse'

describe('plan-parse', () => {
  it('validates required plan schema fields', () => {
    expect(validatePlanSchema({ summary: 'x', steps: [{ title: 'a' }] }).valid).toBe(true)
    expect(validatePlanSchema({ steps: [] }).valid).toBe(false)
    expect(validatePlanSchema(null).valid).toBe(false)
  })

  it('parses plan from fenced JSON', () => {
    const raw = `\`\`\`json
{
  "summary": "Update homepage",
  "steps": [{ "order": 1, "title": "Edit App", "description": "Change copy", "files": ["src/App.tsx"] }],
  "filesLikelyChanged": [{ "path": "src/App.tsx", "reason": "UI", "risk": "low" }],
  "risks": [],
  "approvalQuestion": "Proceed?"
}
\`\`\``
    const result = parseAgentPlanFromResponse(raw)
    expect(result.plan?.summary).toBe('Update homepage')
    expect(result.schema.valid).toBe(true)
  })

  it('fails with schema diagnostics for conversational response', () => {
    const result = parseAgentPlanFromResponse(
      'I will update the counter component in App.tsx for you.'
    )
    expect(result.plan).toBeNull()
    expect(result.extractErrors.some((e) => e.includes('No JSON'))).toBe(true)
  })

  it('exports strict retry reminder', () => {
    expect(PLAN_JSON_STRICT_REMINDER).toContain('ONLY valid JSON')
  })

  it('parses steps as string array', () => {
    const raw = `{
      "summary": "Ship feature",
      "steps": ["Inspect App.tsx", "Update UI"],
      "filesLikelyChanged": [],
      "risks": [],
      "approvalQuestion": "OK?"
    }`
    const result = parseAgentPlanFromResponse(raw)
    expect(result.plan?.steps).toHaveLength(2)
    expect(result.plan?.steps[0]?.title).toBe('Inspect App.tsx')
  })

  it('builds fallback plan from task', () => {
    const plan = buildFallbackPlanFromTask('Add dark mode toggle')
    expect(plan.summary).toContain('dark mode')
    expect(plan.steps.length).toBeGreaterThan(0)
    expect(plan.steps.every((s) => s.title.trim())).toBe(true)
  })
})
