import type { GreenfieldApiMode } from '@/lib/agent/greenfield-api-contract'
import {
  buildExpenseApiSubmitBlock,
  inferExpenseApiUpdateStyle,
} from '@/lib/agent/expense-api-wiring'

export function buildSyncLoadEffect(): string {
  return '    setExpenses(expenseApi.loadExpenses())'
}

export function buildSyncPersistBody(): string {
  return `    setExpenses(next)
    expenseApi.saveExpenses(next)`
}

export function buildSyncSubmitBody(apiSource?: string): string {
  return `${buildExpenseApiSubmitBlock(inferExpenseApiUpdateStyle(apiSource))}
    persist(next)`
}

export function buildSyncDeleteBody(): string {
  return '    persist(expenseApi.deleteExpense(expenses, id))'
}

export function buildAsyncLoadEffect(): string {
  return '    void expenseApi.fetchExpenses().then((rows) => setExpenses(rows))'
}

export function buildAsyncSubmitBody(): string {
  return `    const run = async () => {
      const exists = expenses.some((e) => e.id === expense.id)
      if (exists) {
        await expenseApi.updateExpense(expense.id, {
          title: expense.title,
          amount: expense.amount,
          category: expense.category,
          date: expense.date,
          notes: expense.notes,
        })
      } else {
        await expenseApi.createExpense({
          title: expense.title,
          amount: expense.amount,
          category: expense.category,
          date: expense.date,
          notes: expense.notes,
        })
      }
      const rows = await expenseApi.fetchExpenses()
      setExpenses(rows)
      setEditingExpense(null)
    }
    void run()`
}

export function buildAsyncDeleteBody(): string {
  return `    void (async () => {
      await expenseApi.deleteExpense(id)
      const rows = await expenseApi.fetchExpenses()
      setExpenses(rows)
      if (selectedExpense?.id === id) setSelectedExpense(null)
      if (editingExpense?.id === id) setEditingExpense(null)
    })()`
}

export function buildApiWiringBlocks(
  mode: GreenfieldApiMode,
  opts: { apiFileContent?: string }
): {
  loadEffect: string
  persistBody: string
  submitBody: string
  deleteBody: string
  deleteDeps: string
} {
  if (mode === 'async_rest') {
    return {
      loadEffect: buildAsyncLoadEffect(),
      persistBody: '    setExpenses(next)',
      submitBody: buildAsyncSubmitBody(),
      deleteBody: buildAsyncDeleteBody(),
      deleteDeps: '[expenses, editingExpense, selectedExpense]',
    }
  }

  return {
    loadEffect: buildSyncLoadEffect(),
    persistBody: buildSyncPersistBody(),
    submitBody: buildSyncSubmitBody(opts.apiFileContent),
    deleteBody: buildSyncDeleteBody(),
    deleteDeps: '[expenses, persist, editingExpense, selectedExpense]',
  }
}
