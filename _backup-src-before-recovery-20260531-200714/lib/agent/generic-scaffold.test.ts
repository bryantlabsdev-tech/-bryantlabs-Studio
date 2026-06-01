import { describe, expect, it } from 'vitest'
import {
  createFreshDomainRunContext,
  detectAppIntent,
  formatDomainRoutingLogLine,
  shouldUseGenericScaffoldMode,
} from '@/lib/agent/app-intent'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { buildGenericProductPlanPromptBlock } from '@/lib/agent/generic-product-planning'
import { extractPromptKeywords } from '@/lib/agent/generic-app-verify'
import { inferProductIntent } from '@/lib/agent/product-intent'
import { detectVerifierProfile, extractTaskRequirements } from '@/lib/agent/task-verification/requirements'
import { verifyGenericApp } from '@/lib/agent/domain-packs/generic-pack'

const GAS_TRACKER_PROMPT =
  'Build a production-ready mobile-first Gas Tracker app.'

describe('generic scaffold mode', () => {
  it('gas tracker prompt routes to generic scaffold with product intent', () => {
    expect(detectAppIntent(GAS_TRACKER_PROMPT)).toBe('generic_react_app')
    expect(isGreenfieldCreatePrompt(GAS_TRACKER_PROMPT)).toBe(true)
    expect(shouldUseGenericScaffoldMode(GAS_TRACKER_PROMPT)).toBe(true)
    expect(inferProductIntent(GAS_TRACKER_PROMPT)).toBe('gas_tracker')

    const ctx = createFreshDomainRunContext(GAS_TRACKER_PROMPT)
    expect(ctx.appIntent).toBe('generic_react_app')
    expect(ctx.domainPackId).toBe('generic')
    expect(ctx.scaffoldMode).toBe(true)
    expect(ctx.productIntent).toBe('gas_tracker')
    expect(ctx.broadUiDirectGeneration).toBe(true)
    expect(ctx.broadUiRebuild).toBe(true)
    expect(ctx.enhancementIntent).toBe(false)
    expect(ctx.outcomeChecklistId).toBe('generic_app')
    expect(ctx.requiredClassNames).toEqual([])
    expect(ctx.forbiddenClassNames).toContain('calc-shell')

    const line = formatDomainRoutingLogLine(ctx)
    expect(line).toContain('appIntent=generic_react_app')
    expect(line).toContain('scaffoldMode=true')
    expect(line).toContain('productIntent=gas_tracker')
    expect(line).toContain('broadUiDirectGeneration=true')
    expect(line).toContain('staleDomainStateCleared=true')
    expect(line).toContain('outcomeChecklist=generic_app')
    expect(line).not.toContain('calculator_upgrade')
    expect(line).not.toContain('counter_app')
    expect(line).not.toContain('calc-shell')
  })

  it('gas tracker plan block lists expected modules', () => {
    const block = buildGenericProductPlanPromptBlock(
      GAS_TRACKER_PROMPT,
      'gas_tracker'
    )
    expect(block).toContain('FuelEntryForm')
    expect(block).toContain('StatsCards')
    expect(block).toContain('HistoryList')
    expect(block).toContain('localStorage')
    expect(block).toContain('DYNAMIC PRODUCT BLUEPRINT')
    expect(block).toContain('Do NOT plan calculator-specific classes')
    expect(block).toContain('Do NOT invent NumberButton.tsx')
  })

  it('generic verifier profile and requirements (no calculator checklist)', () => {
    expect(detectVerifierProfile(GAS_TRACKER_PROMPT)).toBe('generic_react_ui')
    const reqs = extractTaskRequirements(GAS_TRACKER_PROMPT, 'generic_react_ui')
    expect(reqs.some((r) => r.id === 'generic_app_entry')).toBe(true)
    expect(reqs.some((r) => r.id === 'add_delete_button')).toBe(false)
    expect(reqs.some((r) => r.id === 'counter_increment')).toBe(false)
    expect(reqs.some((r) => r.id === 'generic_responsive_css')).toBe(true)
  })

  it('extracts fuel-related keywords for DOM verification', () => {
    const keys = extractPromptKeywords(GAS_TRACKER_PROMPT)
    expect(keys.some((k) => /fuel|gas|mpg|tracker/i.test(k))).toBe(true)
  })

  it('generic pack rejects calculator classes in App.tsx', () => {
    const checks = verifyGenericApp({
      objective: GAS_TRACKER_PROMPT,
      projectId: 'p1',
      changedFiles: ['src/App.tsx'],
      fileContents: {
        'src/App.tsx': `export default function App() {
  return <div className="calc-shell"><div className="calc-display">0</div></div>
}`,
        'src/index.css': '.calc-shell { display: grid; } @media (max-width: 600px) { }',
      },
      technical: {
        patchesApplied: true,
        buildPassed: true,
        previewRunning: true,
        diagnosticsClear: true,
      },
      requirements: [],
      profileId: 'generic_react_ui',
    })
    expect(checks.some((c) => c.passed === false && c.detail?.includes('calc-shell'))).toBe(
      true
    )
  })
})
