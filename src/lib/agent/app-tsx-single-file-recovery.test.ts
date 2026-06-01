import { describe, expect, it } from 'vitest'
import {
  buildDeterministicGreenfieldAppShell,
  shouldSkipGenericStrictRetryForAppTsx,
  tryDeterministicGreenfieldAppFallback,
} from '@/lib/agent/app-tsx-single-file-recovery'
import { validateAppEntryTsxFullContent } from '@/lib/agent/app-tsx-full-content'
import { isTsxTypeNameJsxMisparseError } from '@/lib/agent/app-tsx-type-misparse-recovery'

const CALC_OBJECTIVE = 'Build a calculator app from scratch with keypad.'

describe('app-tsx-single-file-recovery', () => {
  it('detects generic TSX type-name misparse diagnostics', () => {
    expect(
      isTsxTypeNameJsxMisparseError([
        "JSX element 'Expense' has no corresponding closing tag",
      ])
    ).toBe(true)
    expect(
      isTsxTypeNameJsxMisparseError([
        "JSX element 'TodoItem' has no corresponding closing tag",
      ])
    ).toBe(true)
  })

  it('skips generic strict retry when App.tsx misparse pattern matches', () => {
    expect(
      shouldSkipGenericStrictRetryForAppTsx([
        "JSX element 'Expense' has no corresponding closing tag",
      ])
    ).toBe(true)
  })

  it('deterministic fallback App.tsx parses for any greenfield objective', () => {
    const content = buildDeterministicGreenfieldAppShell(CALC_OBJECTIVE)
    expect(content).toContain('Calculator')
    expect(content).toContain('projects/calculator')
    const validated = validateAppEntryTsxFullContent(
      'projects/calculator/src/App.tsx',
      content
    )
    expect(validated.ok).toBe(true)
    const fallback = tryDeterministicGreenfieldAppFallback(
      'projects/calculator/src/App.tsx',
      CALC_OBJECTIVE
    )
    expect(fallback?.ok).toBe(true)
  })

  it('skips deterministic shell when multi-file dashboard is planned', () => {
    const planned = [
      'src/App.tsx',
      'src/components/EntryForm.tsx',
      'src/components/SummaryPanel.tsx',
    ]
    const fallback = tryDeterministicGreenfieldAppFallback(
      'src/App.tsx',
      'Build an expense tracker from scratch',
      { plannedPaths: planned }
    )
    expect(fallback).toBeNull()
  })
})
