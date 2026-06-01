import { describe, expect, it } from 'vitest'
import { buildDeterministicGreenfieldAppShell } from '@/lib/agent/app-tsx-single-file-recovery'
import {
  buildDeterministicIntegratedApp,
  inferAssemblyEntityType,
  isValidDeterministicAssemblyCandidate,
} from '@/lib/agent/app-tsx-deterministic-assembly'
import { buildAppAssemblyPlan } from '@/lib/agent/app-tsx-assembly-plan'
import { validateIntegratedGreenfieldApp } from '@/lib/agent/app-tsx-assembly-validation'
import { validateRawFileContent } from '@/lib/agent/broad-ui-direct-generation'
import { detectForbiddenAppJsxTags } from '@/lib/agent/app-tsx-generation-rules'
import { validateAppEntryTsxFullContent } from '@/lib/agent/app-tsx-full-content'
import { evaluateGreenfieldCompletion } from '@/lib/agent/greenfield-completion'
import { hasImportFromModule } from '@/lib/agent/app-tsx-import-detection'

const EXPENSE_PLANNED = [
  'src/types/index.ts',
  'src/lib/api.ts',
  'src/lib/csv.ts',
  'src/components/EntryForm.tsx',
  'src/components/SummaryPanel.tsx',
  'src/components/ItemTable.tsx',
  'src/components/DetailPanel.tsx',
  'src/App.tsx',
]

describe('deterministic integrated App.tsx', () => {
  it('infers Expense entity when Category union is also exported', () => {
    const types = `export type Category = 'Food' | 'Other';
export interface Expense { id: string }`
    expect(inferAssemblyEntityType('expense tracker', types)).toBe('Expense')
  })

  it('imports DetailPanel from planned path', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const content = buildDeterministicIntegratedApp(plan, {
      objective: 'Build expense tracker',
      typesFileContent: 'export type Entry = { id: string }',
    })
    expect(content).toContain("import DetailPanel from './components/DetailPanel'")
    expect(hasImportFromModule(content, 'DetailPanel', ['./components/DetailPanel'])).toBe(
      true
    )
  })

  it('passes TSX validation and integration checks', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const content = buildDeterministicIntegratedApp(plan, {
      objective: 'Build expense tracker',
      typesFileContent: 'export type Entry = { id: string }',
    })
    expect(isValidDeterministicAssemblyCandidate(content, plan)).toBe(true)
    expect(detectForbiddenAppJsxTags(content)).toEqual([])
    const full = validateAppEntryTsxFullContent('src/App.tsx', content)
    expect(full.ok, full.errors.join('; ')).toBe(true)
    const syntax = validateRawFileContent('src/App.tsx', content, 'expense tracker')
    expect(syntax.ok, syntax.errors.join('; ')).toBe(true)
    const integration = validateIntegratedGreenfieldApp(syntax.content, plan)
    expect(integration.ok, integration.errors.join('; ')).toBe(true)
  })

  it('wires onSave and onLogin from generated component sources', () => {
    const api = `export function addExpense(expenses: Expense[], expense: Expense): Expense[] { return expenses }
export function updateExpense(expenses: Expense[], updated: Expense): Expense[] { return expenses }
export function loadExpenses() { return [] }
export function saveExpenses() {}`
    const auth = `export function getSession() { return null }
export function login(u: string) { return { id: '1', username: u } }`
    const planned = [...EXPENSE_PLANNED, 'src/components/AuthScreen.tsx', 'src/lib/auth.ts']
    const plan = buildAppAssemblyPlan(planned)!
    const content = buildDeterministicIntegratedApp(plan!, {
      objective: 'Build expense tracker',
      typesFileContent:
        'export interface Expense { id: string } export interface AuthUser { id: string; username: string }',
      apiFileContent: api,
      authFileContent: auth,
      componentFiles: {
        'src/components/EntryForm.tsx': `interface EntryFormProps { onSave: (e: Expense) => void; editingExpense: Expense | null; onCancelEdit: () => void }`,
        'src/components/AuthScreen.tsx': `interface AuthScreenProps { onLogin: (user: AuthUser) => void }`,
      },
    })
    expect(content).toContain('onSave={handleSubmit}')
    expect(content).toContain('onLogin={handleLogin}')
    expect(content).toContain('authLib.getSession()')
    expect(content).toContain('addExpense(expenses, expense)')
  })

  it('uses updateExpense(expenses, id, data) when api.ts has three parameters', () => {
    const api = `export function updateExpense(expenses: Expense[], id: string, data: Omit<Expense, 'id'>): Expense[] {
  return expenses
}
export function addExpense(expenses: Expense[], data: Omit<Expense, 'id'>): Expense[] {
  return expenses
}`
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const content = buildDeterministicIntegratedApp(plan, {
      objective: 'Build expense tracker',
      typesFileContent: 'export interface Expense { id: string }',
      apiFileContent: api,
    })
    expect(content).toContain('updateExpense(expenses, expense.id, payload)')
  })

  it('wires expense dashboard props and prefers Expense over Category', () => {
    const types = `export type Category = 'Food' | 'Other';
export interface Expense { id: string; title: string; amount: number; category: Category; date: string }`
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const content = buildDeterministicIntegratedApp(plan, {
      objective: 'Build expense tracker',
      typesFileContent: types,
    })
    expect(content).toContain('useState([] as Expense[])')
    expect(content).toMatch(/on(?:Save|Submit)=\{handleSubmit\}/)
    expect(content).toContain('<SummaryPanel expenses={expenses} />')
    expect(content).not.toMatch(/<EntryForm\s*\/>/)
    expect(content).not.toMatch(/<DetailPanel\s*\/>/)
  })

  it('is not a placeholder shell', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const content = buildDeterministicIntegratedApp(plan, {
      objective: 'Build expense tracker',
    })
    expect(content).not.toContain('App shell ready')
    const shell = buildDeterministicGreenfieldAppShell('Build expense tracker')
    expect(content).not.toBe(shell)
  })

  it('wires async api when api.ts uses fetchExpenses/createExpense', () => {
    const api = `export async function fetchExpenses(): Promise<Expense[]> { return [] }
export async function createExpense(data: Omit<Expense, 'id'>): Promise<Expense> { return { id: '1', ...data } as Expense }
export async function updateExpense(id: string, fields: Partial<Expense>): Promise<Expense | null> { return null }
export async function deleteExpense(id: string): Promise<boolean> { return true }`
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const content = buildDeterministicIntegratedApp(plan, {
      objective: 'Build expense tracker',
      typesFileContent: 'export interface Expense { id: string; title: string; amount: number; category: string; date: string; notes?: string }',
      apiFileContent: api,
    })
    expect(content).toContain('fetchExpenses().then')
    expect(content).toContain('createExpense({')
    expect(content).not.toContain('loadExpenses()')
  })

  it('wires onExportCSV when ItemTable requires it', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const content = buildDeterministicIntegratedApp(plan, {
      objective: 'Build expense tracker',
      typesFileContent: 'export interface Expense { id: string }',
      componentFiles: {
        'src/components/ItemTable.tsx': `interface ItemTableProps { expenses: Expense[]; onEdit: (e: Expense) => void; onDelete: (id: string) => void; onExportCSV: () => void }`,
      },
    })
    expect(content).toContain('onExportCSV={handleExportCsv}')
    expect(content).toContain('expenseCsv.exportToCSV(expenses)')
  })

  it('allows greenfield completion when used as App content', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const content = buildDeterministicIntegratedApp(plan, {
      objective: 'Build expense tracker',
      typesFileContent: 'export type Expense = { id: string }',
    })
    const planned = [...EXPENSE_PLANNED, 'src/index.css']
    const r = evaluateGreenfieldCompletion({
      plannedPaths: planned,
      appliedPaths: planned,
      appEntryContent: content,
    })
    expect(r.complete).toBe(true)
  })
})
