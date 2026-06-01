import { describe, expect, it } from 'vitest'
import type { AgentRunSummary } from '@/types/agent-run'
import { formatAgentRunSummaryAsText } from '@/lib/agent/format-run-summary-text'

const sample: AgentRunSummary = {
  overallStatus: 'success',
  updatedAt: 1,
  headline: 'ok',
  target: {
    projectPath: '/tmp/proj',
    provider: 'Ollama Local',
    model: 'llama',
    runBudget: 'Fast run',
  },
  filesCreated: ['src/New.tsx'],
  filesModified: ['src/App.tsx'],
  filesWithErrors: [],
  commandsExecuted: ['npm run build'],
  buildStatus: { label: 'passed', passed: true, finalCommand: 'npm run build' },
  errorsRemaining: [],
  whatBlaiDid: ['Updated app'],
  nextRecommendedAction: 'Open preview and test functionality',
}

describe('formatAgentRunSummaryAsText', () => {
  it('includes key sections for copy', () => {
    const text = formatAgentRunSummaryAsText(sample)
    expect(text).toContain('BLAI Run Summary')
    expect(text).toContain('Files created')
    expect(text).toContain('src/New.tsx')
    expect(text).toContain('Open preview and test functionality')
  })
})
