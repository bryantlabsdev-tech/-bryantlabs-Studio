import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { supportsExpenseTrackerCanonicalProfile } from '@/lib/agent/greenfield-canonical-files'

function norm(path: string): string {
  return normalizeRepoPath(path) || path
}

function componentNameFromPath(path: string): string | null {
  const base = norm(path).split('/').pop() ?? ''
  const m = base.match(/^([A-Za-z]+)\.tsx$/)
  return m?.[1] ?? null
}

export function listComponentStubPaths(
  plannedPaths: string[],
  objective: string
): string[] {
  if (!supportsExpenseTrackerCanonicalProfile(objective, plannedPaths)) {
    return []
  }
  return plannedPaths.filter((p) => {
    const n = norm(p).toLowerCase()
    return n.includes('src/components/') && n.endsWith('.tsx')
  })
}

function stubEntryForm(): string {
  return `import { useEffect, useState } from 'react'
import type { Expense } from '../types'

export interface EntryFormProps {
  onSave: (expense: Expense) => void
  editingExpense: Expense | null
  onCancelEdit: () => void
}

function newExpenseId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return 'exp-' + Date.now().toString(36)
}

function emptyExpense(): Expense {
  return {
    id: newExpenseId(),
    title: '',
    amount: 0,
    category: 'Other',
    date: new Date().toISOString().slice(0, 10),
  }
}

export default function EntryForm({
  onSave,
  editingExpense,
  onCancelEdit,
}: EntryFormProps) {
  const [draft, setDraft] = useState(() => emptyExpense())

  useEffect(() => {
    setDraft(editingExpense ? { ...editingExpense } : emptyExpense())
  }, [editingExpense])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    onSave(draft)
  }

  return (
    <form className="entry-form" onSubmit={submit}>
      <input
        value={draft.title}
        onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
        placeholder="Title"
      />
      <input
        type="number"
        value={draft.amount}
        onChange={(e) =>
          setDraft((d) => ({ ...d, amount: Number(e.target.value) || 0 }))
        }
        placeholder="Amount"
      />
      <input
        value={draft.category}
        onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))}
        placeholder="Category"
      />
      <input
        type="date"
        value={draft.date}
        onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
      />
      <button type="submit">{editingExpense ? 'Update' : 'Add'}</button>
      {editingExpense ? (
        <button type="button" onClick={onCancelEdit}>
          Cancel
        </button>
      ) : null}
    </form>
  )
}
`
}

function stubItemTable(): string {
  return `import type { Expense } from '../types'

export interface ItemTableProps {
  expenses: Expense[]
  onEdit: (expense: Expense) => void
  onDelete: (id: string) => void
  onExportCSV: () => void
}

export default function ItemTable({
  expenses,
  onEdit,
  onDelete,
  onExportCSV,
}: ItemTableProps) {
  return (
    <section className="item-table">
      <div className="item-table-toolbar">
        <button type="button" onClick={onExportCSV}>
          Export CSV
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Title</th>
            <th>Amount</th>
            <th>Category</th>
            <th>Date</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {expenses.map((expense: Expense) => (
            <tr key={expense.id}>
              <td>{expense.title}</td>
              <td>{expense.amount.toFixed(2)}</td>
              <td>{expense.category}</td>
              <td>{expense.date}</td>
              <td>
                <button type="button" onClick={() => onEdit(expense)}>
                  Edit
                </button>
                <button type="button" onClick={() => onDelete(expense.id)}>
                  Delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
`
}

function stubSummaryPanel(): string {
  return `import type { Expense } from '../types'

export interface SummaryPanelProps {
  expenses: Expense[]
}

/** Monthly totals map — index signature only (no angle-bracket generics in .tsx). */
type MonthTotals = { [month: string]: number }

export default function SummaryPanel({ expenses }: SummaryPanelProps) {
  const total = expenses.reduce((sum: number, e: Expense) => sum + e.amount, 0)
  const byMonth = expenses.reduce(
    (acc: MonthTotals, e: Expense) => {
      const key = e.date.slice(0, 7)
      acc[key] = (acc[key] ?? 0) + e.amount
      return acc
    },
    {} as MonthTotals
  )
  const monthKeys = Object.keys(byMonth).sort().reverse()
  return (
    <section className="summary-panel">
      <h2>Summary</h2>
      <p className="summary-total">Total: {total.toFixed(2)}</p>
      <p className="summary-count">Entries: {expenses.length}</p>
      {monthKeys.length > 0 ? (
        <div className="summary-monthly">
          <h3>Monthly</h3>
          <ul>
            {monthKeys.map((month) => (
              <li key={month}>
                {month}: {byMonth[month]!.toFixed(2)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
`
}

function stubDetailPanel(): string {
  return `import type { Expense } from '../types'

export interface DetailPanelProps {
  expense: Expense | null
  onClose: () => void
  onEdit: (expense: Expense) => void
  onDelete: (id: string) => void
}

export default function DetailPanel({
  expense,
  onClose,
  onEdit,
  onDelete,
}: DetailPanelProps) {
  if (!expense) return null
  return (
    <aside className="detail-panel">
      <button type="button" onClick={onClose}>
        Close
      </button>
      <h3>{expense.title}</h3>
      <p>{expense.amount.toFixed(2)}</p>
      <p>{expense.category}</p>
      <p>{expense.date}</p>
      <button type="button" onClick={() => onEdit(expense)}>
        Edit
      </button>
      <button type="button" onClick={() => onDelete(expense.id)}>
        Delete
      </button>
    </aside>
  )
}
`
}

function stubAuthScreen(): string {
  return `import { useState } from 'react'
import type { AuthUser } from '../types'
import { login } from '../lib/auth'

export interface AuthScreenProps {
  onLogin: (user: AuthUser) => void
}

export default function AuthScreen({ onLogin }: AuthScreenProps) {
  const [username, setUsername] = useState('')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = username.trim()
    if (!trimmed) return
    onLogin(login(trimmed))
  }

  return (
    <form className="auth-screen" onSubmit={submit}>
      <input
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        placeholder="Username"
      />
      <button type="submit">Sign in</button>
    </form>
  )
}
`
}

const STUB_BUILDERS: Record<string, () => string> = {
  EntryForm: stubEntryForm,
  ItemTable: stubItemTable,
  SummaryPanel: stubSummaryPanel,
  DetailPanel: stubDetailPanel,
  AuthScreen: stubAuthScreen,
}

export function buildComponentStub(
  path: string,
  plannedPaths: string[],
  objective = 'expense tracker'
): string | null {
  if (!supportsExpenseTrackerCanonicalProfile(objective, plannedPaths)) {
    return null
  }
  const name = componentNameFromPath(path)
  if (!name) return null
  const builder = STUB_BUILDERS[name]
  return builder ? builder() : null
}

/** Stable component sources for App assembly + prop validation in the reliable profile. */
export function buildStubComponentFilesMap(
  plannedPaths: string[],
  objective: string
): Record<string, string> {
  const map: Record<string, string> = {}
  for (const path of listComponentStubPaths(plannedPaths, objective)) {
    const stub = buildComponentStub(path, plannedPaths, objective)
    if (!stub) continue
    const normalized = norm(path)
    map[normalized] = stub
    if (normalized !== path) map[path] = stub
  }
  return map
}
