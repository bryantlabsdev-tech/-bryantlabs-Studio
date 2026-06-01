import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { inferEntityType } from '@/lib/agent/generation-contract'
import { planRequiresAuthUser } from '@/lib/agent/greenfield-lib-signature-validation'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

/** BLAI-generated only — never sent to the LLM bundle for expense-tracker greenfield. */
export const EXPENSE_TRACKER_PLATFORM_OWNED_SUFFIXES = [
  'src/types/index.ts',
  'src/lib/api.ts',
  'src/lib/storage.ts',
  'src/lib/auth.ts',
  'src/lib/csv.ts',
] as const

function normPath(path: string): string {
  return normalizeRepoPath(path) || path
}

function pathEndsWith(path: string, suffix: string): boolean {
  const n = normPath(path).toLowerCase()
  const s = suffix.toLowerCase()
  return n === s || n.endsWith(`/${s}`)
}

export function isGreenfieldPlatformOwnedPath(path: string): boolean {
  if (isMainAppEntryPath(path)) return true
  return EXPENSE_TRACKER_PLATFORM_OWNED_SUFFIXES.some((s) =>
    pathEndsWith(path, s)
  )
}

export function supportsExpenseTrackerCanonicalProfile(
  objective: string,
  plannedPaths: string[]
): boolean {
  if (!/\bexpense\b/i.test(objective)) return false
  const paths = plannedPaths.map(normPath)
  const hasApi = paths.some((p) => pathEndsWith(p, 'src/lib/api.ts'))
  const hasTypes = paths.some((p) => pathEndsWith(p, 'src/types/index.ts'))
  const hasDashboard =
    paths.some((p) => /entryform\.tsx$/i.test(p)) ||
    paths.some((p) => /itemtable\.tsx$/i.test(p))
  return hasApi && hasTypes && hasDashboard
}

export function partitionGreenfieldGenerationPaths(
  paths: string[],
  objective: string
): { llmPaths: string[]; platformOwnedPaths: string[] } {
  if (!supportsExpenseTrackerCanonicalProfile(objective, paths)) {
    return { llmPaths: paths, platformOwnedPaths: [] }
  }
  const platformOwnedPaths = paths.filter((p) => isGreenfieldPlatformOwnedPath(p))
  const llmPaths = paths.filter((p) => !isGreenfieldPlatformOwnedPath(p))
  return { llmPaths, platformOwnedPaths }
}

function buildCanonicalTypes(): string {
  return `export type Category =
  | 'Food'
  | 'Transport'
  | 'Entertainment'
  | 'Bills'
  | 'Other'

export interface Expense {
  id: string
  title: string
  amount: number
  category: Category | string
  date: string
  notes?: string
}

export interface AuthUser {
  id: string
  username: string
}
`
}

function buildCanonicalApi(): string {
  return `import type { Expense } from '../types'

const STORAGE_KEY = 'blai-expenses'

export function loadExpenses(): Expense[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as Expense[]) : []
  } catch {
    return []
  }
}

export function saveExpenses(expenses: Expense[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(expenses))
}

export function addExpense(expenses: Expense[], expense: Expense): Expense[] {
  const next = [...expenses, expense]
  saveExpenses(next)
  return next
}

export function updateExpense(expenses: Expense[], updated: Expense): Expense[] {
  const next = expenses.map((e) => (e.id === updated.id ? updated : e))
  saveExpenses(next)
  return next
}

export function deleteExpense(expenses: Expense[], id: string): Expense[] {
  const next = expenses.filter((e) => e.id !== id)
  saveExpenses(next)
  return next
}
`
}

function buildCanonicalStorage(): string {
  return `export { loadExpenses, saveExpenses } from './api'
`
}

function buildCanonicalAuth(): string {
  return `import type { AuthUser } from '../types'

const SESSION_KEY = 'blai-auth-user'

export function login(username: string): AuthUser {
  const user: AuthUser = {
    id:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : String(Date.now()),
    username: username.trim(),
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify(user))
  return user
}

export function logout(): void {
  localStorage.removeItem(SESSION_KEY)
}

export function getSession(): AuthUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    return JSON.parse(raw) as AuthUser
  } catch {
    return null
  }
}

export function getCurrentUser(): AuthUser | null {
  return getSession()
}
`
}

function buildCanonicalCsv(): string {
  return [
    "import type { Expense } from '../types'",
    '',
    'export function exportToCSV(expenses: Expense[]): void {',
    "  const header = ['id', 'title', 'amount', 'category', 'date', 'notes']",
    '  const rows = expenses.map((e) =>',
    '    [',
    '      e.id,',
    '      e.title,',
    '      String(e.amount),',
    '      e.category,',
    '      e.date,',
    "      e.notes ?? '',",
    '    ]',
    "      .map((cell) => '\"' + String(cell).replace(/\"/g, '\"\"') + '\"')",
    "      .join(',')",
    '  )',
    "  const csv = [header.join(','), ...rows].join('\\n')",
    "  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })",
    '  const url = URL.createObjectURL(blob)',
    "  const a = document.createElement('a')",
    '  a.href = url',
    "  a.download = 'expenses.csv'",
    '  a.click()',
    '  URL.revokeObjectURL(url)',
    '}',
  ].join('\n')
}

export function buildCanonicalFileContent(
  path: string,
  opts: { objective: string; plannedPaths: string[] }
): string | null {
  if (!supportsExpenseTrackerCanonicalProfile(opts.objective, opts.plannedPaths)) {
    return null
  }
  if (isMainAppEntryPath(path)) return null

  if (pathEndsWith(path, 'src/types/index.ts')) {
    return buildCanonicalTypes()
  }
  if (pathEndsWith(path, 'src/lib/api.ts')) {
    return buildCanonicalApi()
  }
  if (pathEndsWith(path, 'src/lib/storage.ts')) {
    return buildCanonicalStorage()
  }
  if (pathEndsWith(path, 'src/lib/auth.ts')) {
    if (!planRequiresAuthUser(opts.plannedPaths)) return null
    return buildCanonicalAuth()
  }
  if (pathEndsWith(path, 'src/lib/csv.ts')) {
    return buildCanonicalCsv()
  }
  return null
}

export function listCanonicalFilesToApply(
  plannedPaths: string[],
  objective: string
): string[] {
  if (!supportsExpenseTrackerCanonicalProfile(objective, plannedPaths)) {
    return []
  }
  return plannedPaths.filter((p) => {
    if (isMainAppEntryPath(p)) return false
    return buildCanonicalFileContent(p, { objective, plannedPaths }) != null
  })
}

/** Stable entity label for logging (matches generation contract). */
export function canonicalProfileEntityType(objective: string): string {
  return inferEntityType(objective)
}
