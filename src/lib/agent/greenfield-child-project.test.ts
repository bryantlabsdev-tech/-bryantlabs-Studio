import { describe, expect, it } from 'vitest'
import {
  filterFileMapToChildProject,
  getGreenfieldChildProjectRelDir,
  inferGreenfieldChildProjectSlug,
  isExplicitBlaiIdeWorkObjective,
  isForbiddenBlaiRootAppWrite,
  prefixPathForGreenfieldChildProject,
  resolveGreenfieldChildProjectTarget,
  rewriteGreenfieldPathsForChildProject,
  shouldIsolateGreenfieldInChildProject,
} from '@/lib/agent/greenfield-child-project'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'

const BLAI_ROOT = '/Users/me/Desktop/APPS/BLAI'
const CALC_OBJECTIVE = 'Build a calculator app from scratch with keypad and history.'
const EXPENSE_MVP =
  'Build a simple Expense Tracker MVP with add expense, delete expense, total spent, localStorage, and dark mode.'

describe('greenfield-child-project', () => {
  it('infers project slug from diverse app prompts', () => {
    expect(inferGreenfieldChildProjectSlug('Build a todo app from scratch')).toBe(
      'todo'
    )
    expect(inferGreenfieldChildProjectSlug('Create a CRM project from scratch')).toBe(
      'crm'
    )
    expect(inferGreenfieldChildProjectSlug(CALC_OBJECTIVE)).toBe('calculator')
  })

  it('isolates greenfield create prompts on BLAI workspace', () => {
    expect(shouldIsolateGreenfieldInChildProject(BLAI_ROOT, CALC_OBJECTIVE)).toBe(
      true
    )
    expect(
      shouldIsolateGreenfieldInChildProject(
        BLAI_ROOT,
        'Fix BLAI agent source in src/App.tsx'
      )
    ).toBe(false)
    expect(isExplicitBlaiIdeWorkObjective('Fix BLAI agent source in src/App.tsx')).toBe(
      true
    )
    expect(shouldIsolateGreenfieldInChildProject('/tmp/my-app', CALC_OBJECTIVE)).toBe(
      false
    )
  })

  it('does not rewrite when repoPath and objective are swapped (call-site bug guard)', () => {
    const swapped = rewriteGreenfieldPathsForChildProject(
      ['src/App.tsx'],
      CALC_OBJECTIVE,
      BLAI_ROOT
    )
    expect(swapped).toEqual(['src/App.tsx'])
  })

  it('rewrites src paths under projects/<slug> for BLAI greenfield', () => {
    const target = resolveGreenfieldChildProjectTarget(BLAI_ROOT, CALC_OBJECTIVE)
    expect(target?.childRelDir).toBe('projects/calculator')
    const paths = rewriteGreenfieldPathsForChildProject(
      ['src/App.tsx', 'src/index.css'],
      BLAI_ROOT,
      CALC_OBJECTIVE
    )
    expect(paths).toEqual([
      'projects/calculator/src/App.tsx',
      'projects/calculator/src/index.css',
    ])
  })

  it('prefixPathForGreenfieldChildProject leaves already-prefixed paths', () => {
    expect(
      prefixPathForGreenfieldChildProject(
        'projects/calculator/src/App.tsx',
        'projects/calculator'
      )
    ).toBe('projects/calculator/src/App.tsx')
  })

  it('blocks root src writes when child project is active', () => {
    expect(isForbiddenBlaiRootAppWrite(BLAI_ROOT, 'src/App.tsx', CALC_OBJECTIVE)).toBe(
      true
    )
    expect(
      isForbiddenBlaiRootAppWrite(
        BLAI_ROOT,
        'projects/calculator/src/App.tsx',
        CALC_OBJECTIVE
      )
    ).toBe(false)
  })

  it('filterFileMapToChildProject ignores BLAI root paths', () => {
    const map: ProjectFileMap = {
      projectId: 'p1',
      existingPaths: new Set([
        'package.json',
        'src/App.tsx',
        'projects/calculator/package.json',
      ]),
      indexedPaths: new Set(),
      missingOnDisk: [],
      notInIndex: [],
      discoveredAt: Date.now(),
    }
    const filtered = filterFileMapToChildProject(map, 'projects/calculator')
    expect(filtered.existingPaths.has('package.json')).toBe(true)
    expect(filtered.existingPaths.has('src/App.tsx')).toBe(false)
  })

  it('expense MVP uses dynamic slug not a hardcoded test folder', () => {
    expect(getGreenfieldChildProjectRelDir(EXPENSE_MVP)).toBe(
      'projects/expense-tracker'
    )
  })

  it('does not use generic production slug when expense tracker is in the prompt', () => {
    expect(
      inferGreenfieldChildProjectSlug(
        'Build a production-ready Expense Tracker app with dashboard and CSV export'
      )
    ).toBe('expense-tracker')
    expect(
      inferGreenfieldChildProjectSlug(
        'Build production app with expense tracker dashboard and localStorage'
      )
    ).toBe('expense-tracker')
  })
})
