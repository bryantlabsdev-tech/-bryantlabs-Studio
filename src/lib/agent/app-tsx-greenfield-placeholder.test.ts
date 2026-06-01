import { describe, expect, it } from 'vitest'
import { buildDeterministicGreenfieldAppShell } from '@/lib/agent/app-tsx-single-file-recovery'
import {
  isGreenfieldAppPlaceholderShell,
  requiresGreenfieldAppIntegration,
} from '@/lib/agent/app-tsx-greenfield-placeholder'

describe('greenfield App placeholder detection', () => {
  it('detects deterministic shell markers', () => {
    const shell = buildDeterministicGreenfieldAppShell(
      'Build an expense tracker from scratch'
    )
    expect(isGreenfieldAppPlaceholderShell(shell)).toBe(true)
    expect(shell).toContain('App shell ready')
  })

  it('requires integration for multi-file dashboard plans', () => {
    const planned = [
      'src/App.tsx',
      'src/components/EntryForm.tsx',
      'src/components/SummaryPanel.tsx',
      'src/lib/api.ts',
    ]
    expect(requiresGreenfieldAppIntegration(planned)).toBe(true)
  })

  it('does not require integration for App-only plans', () => {
    expect(
      requiresGreenfieldAppIntegration(['src/App.tsx', 'src/index.css'])
    ).toBe(false)
  })
})
