import { useCallback, useEffect, useMemo, useState } from 'react'

const STORAGE_KEY = 'bl-expense-tracker-v1'

const DEFAULT_CATEGORIES = ['Food', 'Transport', 'Bills', 'Entertainment', 'Other'] as const

type CategoryName = (typeof DEFAULT_CATEGORIES)[number] | string

interface ExpenseRecord {
  id: string
  amount: number
  category: CategoryName
  description: string
  date: string
}

interface ExpenseDraft {
  amount: string
  category: CategoryName
  description: string
  date: string
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function loadRecords(): ExpenseRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (row): row is ExpenseRecord =>
        row &&
        typeof row === 'object' &&
        typeof (row as ExpenseRecord).id === 'string' &&
        typeof (row as ExpenseRecord).amount === 'number' &&
        typeof (row as ExpenseRecord).category === 'string' &&
        typeof (row as ExpenseRecord).description === 'string' &&
        typeof (row as ExpenseRecord).date === 'string'
    )
  } catch {
    return []
  }
}

function saveRecords(records: ExpenseRecord[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records))
}

function formatMoney(amount: number): string {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(amount)
}

function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7)
}

function currentMonthKey(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function emptyDraft(): ExpenseDraft {
  return {
    amount: '',
    category: DEFAULT_CATEGORIES[0],
    description: '',
    date: todayIso(),
  }
}

function recordsToCsv(rows: ExpenseRecord[]): string {
  const header = 'id,date,category,description,amount'
  const lines = rows.map((r) =>
    [r.id, r.date, r.category, r.description.replace(/"/g, '""'), r.amount]
      .map((cell) => `"${String(cell)}"`)
      .join(',')
  )
  return [header, ...lines].join('\n')
}

function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

const inputClass =
  'w-full rounded-lg border border-bl-border bg-bl-surface-2 px-3 py-2 text-sm text-bl-text outline-none focus:border-bl-accent'

const btnPrimary =
  'rounded-lg bg-bl-accent px-4 py-2 text-sm font-medium text-white hover:bg-bl-accent-hover'

const btnSecondary =
  'rounded-lg border border-bl-border bg-bl-surface-2 px-3 py-2 text-sm text-bl-text hover:border-bl-muted'

const btnDanger =
  'rounded-lg border border-bl-danger/40 bg-bl-danger/10 px-3 py-2 text-sm text-bl-danger hover:bg-bl-danger/20'

export default function App() {
  const [records, setRecords] = useState<ExpenseRecord[]>(() => loadRecords())
  const [draft, setDraft] = useState<ExpenseDraft>(emptyDraft)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [customCategory, setCustomCategory] = useState('')
  const [filterMonth, setFilterMonth] = useState(currentMonthKey())

  useEffect(() => {
    saveRecords(records)
  }, [records])

  const categories = useMemo(() => {
    const fromData = records.map((r) => r.category)
    return [...new Set([...DEFAULT_CATEGORIES, ...fromData])].sort()
  }, [records])

  const filteredRecords = useMemo(
    () => records.filter((r) => monthKey(r.date) === filterMonth),
    [records, filterMonth]
  )

  const dashboardTotal = useMemo(
    () => filteredRecords.reduce((sum, r) => sum + r.amount, 0),
    [filteredRecords]
  )

  const allTimeTotal = useMemo(
    () => records.reduce((sum, r) => sum + r.amount, 0),
    [records]
  )

  const monthlySummary = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of records) {
      const key = monthKey(row.date)
      map.set(key, (map.get(key) ?? 0) + row.amount)
    }
    return [...map.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, total]) => ({ month, total }))
  }, [records])

  const byCategory = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of filteredRecords) {
      map.set(row.category, (map.get(row.category) ?? 0) + row.amount)
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [filteredRecords])

  const resetForm = useCallback(() => {
    setDraft(emptyDraft())
    setEditingId(null)
    setCustomCategory('')
  }, [])

  const startEdit = useCallback((row: ExpenseRecord) => {
    setEditingId(row.id)
    setDraft({
      amount: String(row.amount),
      category: row.category,
      description: row.description,
      date: row.date,
    })
    setCustomCategory(
      (DEFAULT_CATEGORIES as readonly string[]).includes(row.category) ? '' : row.category
    )
  }, [])

  const submitExpense = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault()
      const amount = Number.parseFloat(draft.amount)
      if (!Number.isFinite(amount) || amount <= 0) return
      const category =
        draft.category === 'Other' && customCategory.trim()
          ? customCategory.trim()
          : draft.category
      const payload: ExpenseRecord = {
        id: editingId ?? generateId(),
        amount,
        category,
        description: draft.description.trim() || 'Expense',
        date: draft.date,
      }
      setRecords((prev) => {
        if (editingId) {
          return prev.map((r) => (r.id === editingId ? payload : r))
        }
        return [payload, ...prev]
      })
      resetForm()
    },
    [customCategory, draft, editingId, resetForm]
  )

  const deleteRecord = useCallback((id: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== id))
    setEditingId((current) => (current === id ? null : current))
  }, [])

  const exportCsv = useCallback(() => {
    const stamp = todayIso()
    downloadCsv(`expenses-${stamp}.csv`, recordsToCsv(records))
  }, [records])

  return (
    <div className="min-h-screen overflow-y-auto bg-bl-bg text-bl-text">
      <div className="mx-auto flex w-full max-w-lg flex-col gap-4 p-4 pb-10">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold">Expense Tracker</h1>
            <p className="text-sm text-bl-muted">Local storage · CSV export · dark theme</p>
          </div>
          <button type="button" className={btnSecondary} onClick={exportCsv}>
            Export CSV
          </button>
        </header>

        <section
          className="grid grid-cols-2 gap-3"
          aria-label="Dashboard totals"
        >
          <article className="rounded-xl border border-bl-border bg-bl-surface p-4">
            <p className="text-xs text-bl-muted">This month</p>
            <p className="mt-1 text-lg font-semibold">{formatMoney(dashboardTotal)}</p>
            <p className="text-xs text-bl-muted">{filteredRecords.length} expenses</p>
          </article>
          <article className="rounded-xl border border-bl-border bg-bl-surface p-4">
            <p className="text-xs text-bl-muted">All time</p>
            <p className="mt-1 text-lg font-semibold">{formatMoney(allTimeTotal)}</p>
            <p className="text-xs text-bl-muted">{records.length} total</p>
          </article>
        </section>

        <section
          className="rounded-xl border border-bl-border bg-bl-surface p-4"
          aria-label="Add or edit expense"
        >
          <h2 className="mb-3 text-sm font-semibold">
            {editingId ? 'Edit expense' : 'Add expense'}
          </h2>
          <form className="flex flex-col gap-3" onSubmit={submitExpense}>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-bl-muted">Amount</span>
              <input
                className={inputClass}
                type="number"
                min="0.01"
                step="0.01"
                required
                value={draft.amount}
                onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-bl-muted">Date</span>
              <input
                className={inputClass}
                type="date"
                required
                value={draft.date}
                onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-bl-muted">Category</span>
              <select
                className={inputClass}
                value={draft.category}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, category: e.target.value as CategoryName }))
                }
              >
                {categories.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {(draft.category === 'Other' || customCategory) && (
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-bl-muted">Custom category</span>
                <input
                  className={inputClass}
                  type="text"
                  placeholder="e.g. Health"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                />
              </label>
            )}
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-bl-muted">Description</span>
              <input
                className={inputClass}
                type="text"
                value={draft.description}
                onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                placeholder="What was this for?"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={btnPrimary}>
                {editingId ? 'Save changes' : 'Add expense'}
              </button>
              {editingId && (
                <button type="button" className={btnSecondary} onClick={resetForm}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        <section
          className="rounded-xl border border-bl-border bg-bl-surface p-4"
          aria-label="Monthly summary"
        >
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-semibold">Monthly summary</h2>
            <label className="flex items-center gap-2 text-sm text-bl-muted">
              <span>View</span>
              <input
                className={inputClass + ' w-auto'}
                type="month"
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
              />
            </label>
          </div>
          <ul className="flex flex-col gap-2 text-sm">
            {monthlySummary.length === 0 && (
              <li className="text-bl-muted">No expenses yet.</li>
            )}
            {monthlySummary.map(({ month, total }) => (
              <li
                key={month}
                className="flex items-center justify-between rounded-lg bg-bl-surface-2 px-3 py-2"
              >
                <span>{month}</span>
                <strong>{formatMoney(total)}</strong>
              </li>
            ))}
          </ul>
          {byCategory.length > 0 && (
            <div className="mt-4 border-t border-bl-border pt-3">
              <h3 className="mb-2 text-xs font-semibold text-bl-muted">
                By category ({filterMonth})
              </h3>
              <ul className="flex flex-col gap-1 text-sm">
                {byCategory.map(([name, total]) => (
                  <li key={name} className="flex justify-between">
                    <span>{name}</span>
                    <span>{formatMoney(total)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section
          className="rounded-xl border border-bl-border bg-bl-surface p-4"
          aria-label="Expense list"
        >
          <h2 className="mb-3 text-sm font-semibold">Expenses</h2>
          <ul className="flex flex-col gap-2">
            {filteredRecords.length === 0 && (
              <li className="text-sm text-bl-muted">No expenses for {filterMonth}.</li>
            )}
            {filteredRecords.map((row) => (
              <li
                key={row.id}
                className="flex flex-col gap-2 rounded-lg border border-bl-border bg-bl-surface-2 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-semibold">{formatMoney(row.amount)}</p>
                  <p className="text-sm">{row.description}</p>
                  <p className="text-xs text-bl-muted">
                    {row.category} · {row.date}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={btnSecondary}
                    onClick={() => startEdit(row)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className={btnDanger}
                    onClick={() => deleteRecord(row.id)}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
