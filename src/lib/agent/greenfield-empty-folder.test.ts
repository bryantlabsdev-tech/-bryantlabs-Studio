import { describe, expect, it } from 'vitest'
import {
  isGreenfieldCreatePrompt,
  detectGreenfieldWorkspace,
  shouldAutoScaffoldWorkspace,
  shouldEnableScaffoldMode,
  formatGreenfieldDetectionLog,
} from '@/lib/agent/greenfield-detection'
import { createFreshDomainRunContext } from '@/lib/agent/app-intent'
import { inferPlanningMode } from '@/lib/agent/planning-mode'
import { detectWorkspaceStack } from '@/lib/agent/workspace-stack'
import { buildGenericProductBlueprint } from '@/lib/agent/generic-product-blueprint'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
const GAS_PROMPT =
  'Build a production-ready mobile-first Gas Tracker app from scratch'
const EXPENSE_MVP =
  'Build a simple Expense Tracker MVP with add expense, delete expense, total spent, localStorage, and dark mode.'

function emptyFileMap(): ProjectFileMap {
  return {
    projectId: 'p1',
    existingPaths: new Set(),
    indexedPaths: new Set(),
    missingOnDisk: [],
    notInIndex: [],
    discoveredAt: Date.now(),
  }
}

function viteFileMap(): ProjectFileMap {
  const paths = new Set([
    'package.json',
    'vite.config.ts',
    'src/main.tsx',
    'src/App.tsx',
    'src/index.css',
    'tsconfig.json',
  ])
  return {
    projectId: 'p1',
    existingPaths: paths,
    indexedPaths: paths,
    missingOnDisk: [],
    notInIndex: [],
    discoveredAt: Date.now(),
  }
}

describe('greenfield empty folder', () => {
  it('detects gas tracker from scratch as greenfield create', () => {
    expect(isGreenfieldCreatePrompt(GAS_PROMPT)).toBe(true)
    expect(shouldEnableScaffoldMode(GAS_PROMPT)).toBe(true)
  })

  it('detects simple expense tracker MVP as greenfield create', () => {
    expect(isGreenfieldCreatePrompt(EXPENSE_MVP)).toBe(true)
    expect(shouldEnableScaffoldMode(EXPENSE_MVP)).toBe(true)
    const ctx = createFreshDomainRunContext(EXPENSE_MVP)
    expect(ctx.scaffoldMode).toBe(true)
  })

  it('empty folder is missing project scaffold', () => {
    const ws = detectGreenfieldWorkspace(emptyFileMap())
    expect(ws.folderIsEmpty).toBe(true)
    expect(ws.missingProjectScaffold).toBe(true)
    expect(detectWorkspaceStack(emptyFileMap()).needsViteScaffold).toBe(true)
  })

  it('auto-scaffold when greenfield prompt and empty workspace', () => {
    const state = {
      greenfield: true,
      folderIsEmpty: true,
      missingProjectScaffold: true,
      stack: detectWorkspaceStack(emptyFileMap()),
    }
    expect(shouldAutoScaffoldWorkspace(GAS_PROMPT, state)).toBe(true)
  })

  it('existing vite project does not auto-scaffold', () => {
    const map = viteFileMap()
    const ws = detectGreenfieldWorkspace(map, { hasPackageJson: true })
    expect(ws.missingProjectScaffold).toBe(false)
    expect(
      shouldAutoScaffoldWorkspace(GAS_PROMPT, {
        greenfield: true,
        missingProjectScaffold: ws.missingProjectScaffold,
      })
    ).toBe(false)
  })

  it('domain context enables scaffold mode and create_new planning', () => {
    const ctx = createFreshDomainRunContext(GAS_PROMPT)
    expect(ctx.scaffoldMode).toBe(true)
    expect(ctx.enhancementIntent).toBe(false)
    expect(ctx.broadUiRebuild).toBe(true)
    expect(ctx.broadUiDirectGeneration).toBe(true)
    expect(inferPlanningMode(GAS_PROMPT, undefined, { scaffoldMode: true })).toBe(
      'create_new'
    )
    const line = formatGreenfieldDetectionLog(
      {
        greenfield: true,
        folderIsEmpty: true,
        missingProjectScaffold: true,
        stack: detectWorkspaceStack(emptyFileMap()),
      },
      { scaffoldMode: true, planningMode: 'create_new' }
    )
    expect(line).toContain('greenfield=true')
    expect(line).toContain('folderIsEmpty=true')
    expect(line).toContain('missingProjectScaffold=true')
    expect(line).toContain('scaffoldMode=true')
  })

  it('non-greenfield edit does not enable scaffold mode', () => {
    expect(isGreenfieldCreatePrompt('Fix typo in App.tsx')).toBe(false)
    expect(createFreshDomainRunContext('Fix typo in App.tsx').scaffoldMode).toBe(false)
  })

  it('generic blueprint plans paths for gas tracker from scratch', () => {
    const bp = buildGenericProductBlueprint(GAS_PROMPT)
    expect(bp.broadUiDirectPaths).toContain('src/App.tsx')
    expect(bp.broadUiDirectPaths).toContain('src/index.css')
  })
})

describe('preflight policy', () => {
  it('greenfield create allows empty index path in preflight logic', () => {
    expect(isGreenfieldCreatePrompt(GAS_PROMPT)).toBe(true)
    expect(isGreenfieldCreatePrompt('Fix typo in App.tsx')).toBe(false)
  })
})
