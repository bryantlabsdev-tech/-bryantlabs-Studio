import { describe, expect, it, vi } from 'vitest'
import { buildDeterministicGreenfieldAppShell } from '@/lib/agent/app-tsx-single-file-recovery'
import {
  evaluateGreenfieldCompletion,
  APP_INTEGRATION_REQUIRED_REASON,
} from '@/lib/agent/greenfield-completion'
import {
  finalizeGreenfieldAppIntegration,
  runGreenfieldAppAssembly,
  buildAppAssemblyUserPrompt,
  logFailedAssemblyContent,
  MAX_APP_ASSEMBLY_PROVIDER_ATTEMPTS,
} from '@/lib/agent/app-tsx-assembly'
import { buildAppAssemblyPlan } from '@/lib/agent/app-tsx-assembly-plan'
import { validateIntegratedGreenfieldApp } from '@/lib/agent/app-tsx-assembly-validation'
import { validateRawFileContent } from '@/lib/agent/broad-ui-direct-generation'
import { buildDeterministicIntegratedApp } from '@/lib/agent/app-tsx-deterministic-assembly'
import { hasImportFromModule } from '@/lib/agent/app-tsx-import-detection'
import { buildStubComponentFilesMap } from '@/lib/agent/greenfield-component-stubs'
import { buildCanonicalFileContent } from '@/lib/agent/greenfield-canonical-files'

vi.mock('@/lib/ide/files', () => ({
  readProjectFile: vi.fn(async () => ({ content: '' })),
}))

vi.mock('@/lib/agent/bundle-file-apply', () => ({
  applyGreenfieldBundleFile: vi.fn(async () => ({
    ok: true,
    patch: {
      id: 'patch-app',
      path: 'src/App.tsx',
      hunks: [],
      summary: 'test',
    },
  })),
}))

const EXPENSE_PLANNED = [
  'src/types/index.ts',
  'src/lib/api.ts',
  'src/lib/csv.ts',
  'src/lib/storage.ts',
  'src/components/AuthScreen.tsx',
  'src/components/EntryForm.tsx',
  'src/components/SummaryPanel.tsx',
  'src/components/ItemTable.tsx',
  'src/components/DetailPanel.tsx',
  'src/App.tsx',
  'src/index.css',
]

const SHELL_APP = buildDeterministicGreenfieldAppShell(
  'Build an expense tracker from scratch'
)

const INVALID_TSX_APP = `import DetailPanel from './components/DetailPanel'
export default function App() {
  const x = items.map((e) => e.id >
  return <DetailPanel />
}
`

const WIRED_APP = `import { useState } from 'react'
import type { Expense } from './types'
import EntryForm from './components/EntryForm'
import SummaryPanel from './components/SummaryPanel'
import ItemTable from './components/ItemTable'
import DetailPanel from './components/DetailPanel'

export default function App() {
  const [expenses, setExpenses] = useState([] as Expense[])
  const [editingExpense, setEditingExpense] = useState(null as Expense | null)
  const [selectedExpense, setSelectedExpense] = useState(null as Expense | null)
  const handleSubmit = (expense: Expense) => {
    setExpenses((prev) => {
      const idx = prev.findIndex((e) => e.id === expense.id)
      if (idx >= 0) {
        const next = [...prev]
        next[idx] = expense
        return next
      }
      return [...prev, expense]
    })
    setEditingExpense(null)
  }
  const handleEdit = (expense: Expense) => {
    setEditingExpense(expense)
    setSelectedExpense(null)
  }
  const handleDelete = (id: string) => {
    setExpenses((prev) => prev.filter((e) => e.id !== id))
  }
  const closeDetail = () => setSelectedExpense(null)
  const cancelEdit = () => setEditingExpense(null)
  return (
    <div className="app">
      <SummaryPanel expenses={expenses} />
      <EntryForm onSubmit={handleSubmit} editingExpense={editingExpense} onCancelEdit={cancelEdit} />
      <ItemTable expenses={expenses} onEdit={handleEdit} onDelete={handleDelete} />
      <DetailPanel expense={selectedExpense} onClose={closeDetail} onEdit={handleEdit} onDelete={handleDelete} />
    </div>
  )
}
`

describe('evaluateGreenfieldCompletion App integration', () => {
  it('fails when 11 paths applied but App.tsx is placeholder shell', () => {
    const r = evaluateGreenfieldCompletion({
      plannedPaths: EXPENSE_PLANNED,
      appliedPaths: EXPENSE_PLANNED,
      appEntryContent: SHELL_APP,
    })
    expect(r.complete).toBe(false)
    expect(r.appIntegrationRequired).toBe(true)
    expect(r.failed.some((f) => f.path === 'src/App.tsx')).toBe(true)
    expect(
      r.failed.some((f) => f.reason === APP_INTEGRATION_REQUIRED_REASON)
    ).toBe(true)
  })

  it('passes when App imports and renders planned components', () => {
    const r = evaluateGreenfieldCompletion({
      plannedPaths: EXPENSE_PLANNED,
      appliedPaths: EXPENSE_PLANNED,
      appEntryContent: WIRED_APP,
    })
    expect(r.complete).toBe(true)
    expect(r.appIntegrationRequired).toBeUndefined()
  })

  it('shell App cannot complete when appIntegration required', () => {
    const r = evaluateGreenfieldCompletion({
      plannedPaths: EXPENSE_PLANNED,
      appliedPaths: EXPENSE_PLANNED,
      appEntryContent: SHELL_APP,
    })
    expect(r.complete).toBe(false)
    expect(r.appIntegrationRequired).toBe(true)
  })
})

describe('post-bundle App assembly', () => {
  it('assembly prompt lists planned components', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const prompt = buildAppAssemblyUserPrompt({
      objective: 'Build expense tracker',
      plan,
      fileSnippets: [
        {
          path: 'src/components/EntryForm.tsx',
          content: 'export default function EntryForm() { return null }',
        },
      ],
    })
    expect(prompt).toContain('EntryForm')
    expect(prompt).toContain('./components/EntryForm')
    expect(prompt).toContain('App shell ready')
  })

  it('validateIntegratedGreenfieldApp rejects shell', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const v = validateIntegratedGreenfieldApp(SHELL_APP, plan)
    expect(v.ok).toBe(false)
  })

  it('validateIntegratedGreenfieldApp accepts wired dashboard with default imports', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    expect(
      hasImportFromModule(WIRED_APP, 'DetailPanel', ['./components/DetailPanel'])
    ).toBe(true)
    const v = validateIntegratedGreenfieldApp(WIRED_APP, plan)
    expect(v.ok).toBe(true)
  })

  it('logs failed assembly content', () => {
    const lines: string[] = []
    logFailedAssemblyContent(
      'src/App.tsx',
      INVALID_TSX_APP,
      ['TSX parse failed'],
      (line) => lines.push(line)
    )
    expect(lines.some((l) => l.includes('failed_content'))).toBe(true)
    expect(lines.some((l) => l.includes('DetailPanel'))).toBe(true)
  })

  it('invalid TSX triggers provider retry then succeeds', async () => {
    const fileMap = new Map<string, string>()
    for (const p of EXPENSE_PLANNED) {
      if (p.includes('/components/')) {
        const name = p.split('/').pop()!.replace('.tsx', '')
        fileMap.set(p, `export default function ${name}() { return null }`)
      } else if (p === 'src/types/index.ts') {
        fileMap.set(p, 'export type Expense = { id: string }')
      } else {
        fileMap.set(p, 'export {}')
      }
    }
    let calls = 0
    const result = await runGreenfieldAppAssembly({
      projectId: 'p',
      sessionId: 's',
      objective: 'expense tracker',
      settings: {} as import('@/types').AppSettings,
      plannedPaths: EXPENSE_PLANNED,
      fileContentsByPath: fileMap,
      allowDiskApply: true,
      generateAppContent: async (_prompt, _plan, attempt) => {
        calls += 1
        if (attempt < 2) return INVALID_TSX_APP
        return WIRED_APP
      },
    })
    expect(calls).toBe(2)
    expect(result.ok).toBe(true)
    expect(result.providerAttempts).toBe(2)
  })

  it('uses deterministic fallback when provider output keeps failing', async () => {
    const fileMap = new Map<string, string>()
    for (const p of EXPENSE_PLANNED) {
      if (p.includes('/components/')) {
        const name = p.split('/').pop()!.replace('.tsx', '')
        fileMap.set(p, `export default function ${name}() { return null }`)
      } else if (p === 'src/types/index.ts') {
        fileMap.set(p, 'export type Expense = { id: string }')
      } else if (p === 'src/lib/api.ts') {
        fileMap.set(
          p,
          `export function loadExpenses() { return [] }
export function saveExpenses(_e: unknown) {}
export function addExpense(e: unknown[], x: unknown) { return e }
export function updateExpense(e: unknown[], x: unknown) { return e }
export function deleteExpense(e: unknown[], id: string) { return e }`
        )
      } else {
        fileMap.set(p, 'export {}')
      }
    }
    const logs: string[] = []
    const result = await runGreenfieldAppAssembly({
      projectId: 'p',
      sessionId: 's',
      objective: 'Build expense tracker from scratch',
      settings: {} as import('@/types').AppSettings,
      plannedPaths: EXPENSE_PLANNED,
      fileContentsByPath: fileMap,
      allowDiskApply: true,
      onLog: (line) => logs.push(line),
      generateAppContent: async () => INVALID_TSX_APP,
    })
    expect(result.ok).toBe(true)
    expect(result.usedDeterministicFallback).toBe(true)
    expect(logs.some((l) => l.includes('deterministic_fallback'))).toBe(true)
    expect(result.content).toContain("import DetailPanel from './components/DetailPanel'")
    expect(result.content).not.toContain('App shell ready')
  })

  it('post-bundle assembly rewrites shell via provider', async () => {
    const contents = new Map<string, string>()
    for (const p of EXPENSE_PLANNED) {
      if (p === 'src/App.tsx') contents.set(p, SHELL_APP)
      else if (p.endsWith('.tsx') && p.includes('/components/')) {
        const name = p.split('/').pop()!.replace('.tsx', '')
        contents.set(
          p,
          `export default function ${name}() { return <div>${name}</div> }`
        )
      } else if (p === 'src/types/index.ts') {
        contents.set(p, 'export type Expense = { id: string }')
      } else {
        contents.set(p, 'export {}')
      }
    }

    const result = await finalizeGreenfieldAppIntegration({
      plannedPaths: EXPENSE_PLANNED,
      appliedPaths: [...EXPENSE_PLANNED],
      failures: [],
      fileContentsByPath: contents,
      projectId: 'proj-1',
      sessionId: 'sess-1',
      objective: 'Build expense tracker',
      settings: {} as import('@/types').AppSettings,
      allowDiskApply: true,
      generateAppContent: async () => WIRED_APP,
    })

    expect(result.assemblyAttempted).toBe(true)
    expect(result.assemblySucceeded).toBe(true)
    expect(result.completion.complete).toBe(true)
    expect(contents.get('src/App.tsx')).toContain('EntryForm')
    expect(contents.get('src/App.tsx')).not.toContain('App shell ready')
  })

  it('stores failed provider output in file map during retry', async () => {
    const fileMap = new Map<string, string>()
    for (const p of EXPENSE_PLANNED) {
      if (p.includes('/components/')) {
        fileMap.set(p, 'export default function C() { return null }')
      } else if (p === 'src/types/index.ts') {
        fileMap.set(p, 'export type Expense = { id: string }')
      } else {
        fileMap.set(p, 'export {}')
      }
    }
    await runGreenfieldAppAssembly({
      projectId: 'p',
      sessionId: 's',
      objective: 'expense tracker',
      settings: {} as import('@/types').AppSettings,
      plannedPaths: EXPENSE_PLANNED,
      fileContentsByPath: fileMap,
      allowDiskApply: true,
      generateAppContent: async (_p, _plan, attempt) =>
        attempt === 1 ? INVALID_TSX_APP : WIRED_APP,
    })
    expect(fileMap.has('__assembly_failed_src/App.tsx')).toBe(true)
    expect(fileMap.get('__assembly_failed_src/App.tsx')).toContain('DetailPanel')
  })

  it('deterministic template is used after max provider attempts', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const det = buildDeterministicIntegratedApp(plan, {
      objective: 'expense tracker',
      typesFileContent: 'export type Expense = { id: string }',
    })
    expect(MAX_APP_ASSEMBLY_PROVIDER_ATTEMPTS).toBeGreaterThanOrEqual(2)
    expect(det).toContain('DetailPanel')
  })

  it('reliable profile skips providers and validates App against stub contracts', async () => {
    const fileMap = new Map<string, string>()
    const stubContracts = buildStubComponentFilesMap(
      EXPENSE_PLANNED,
      'Build expense tracker from scratch'
    )
    for (const p of EXPENSE_PLANNED) {
      if (p.includes('/components/')) {
        const enhanced = stubContracts[p] ?? stubContracts['src/components/AuthScreen.tsx']
        if (p.endsWith('AuthScreen.tsx') && enhanced) {
          fileMap.set(
            p,
            enhanced.replace(
              'onLogin: (user: AuthUser) => void',
              'onLoginSuccess: (user: AuthUser) => void'
            ).replace(/\bonLogin\b/g, 'onLoginSuccess')
          )
        } else {
          fileMap.set(p, stubContracts[p] ?? 'export default function C() { return null }')
        }
      } else if (p === 'src/types/index.ts') {
        fileMap.set(p, buildCanonicalFileContent(p, {
          objective: 'expense tracker',
          plannedPaths: EXPENSE_PLANNED,
        })!)
      } else if (p === 'src/lib/api.ts' || p === 'src/lib/auth.ts' || p === 'src/lib/csv.ts') {
        fileMap.set(
          p,
          buildCanonicalFileContent(p, {
            objective: 'expense tracker',
            plannedPaths: EXPENSE_PLANNED,
          })!
        )
      } else {
        fileMap.set(p, 'export {}')
      }
    }
    let providerCalls = 0
    const logs: string[] = []
    const result = await runGreenfieldAppAssembly({
      projectId: 'p',
      sessionId: 's',
      objective: 'Build expense tracker from scratch',
      settings: {} as import('@/types').AppSettings,
      plannedPaths: EXPENSE_PLANNED,
      fileContentsByPath: fileMap,
      allowDiskApply: true,
      reliableExpenseTracker: true,
      stubComponentContracts: stubContracts,
      onLog: (line) => logs.push(line),
      generateAppContent: async () => {
        providerCalls += 1
        return INVALID_TSX_APP
      },
    })
    expect(providerCalls).toBe(0)
    expect(result.ok).toBe(true)
    expect(result.content).toContain('onSave={handleSubmit}')
    expect(logs.some((l) => l.includes('reliable_skip_providers'))).toBe(true)
  })
})
