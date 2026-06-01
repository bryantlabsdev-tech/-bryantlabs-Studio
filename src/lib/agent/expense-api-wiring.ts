/** How generated src/lib/api.ts expects updateExpense to be called from App.tsx. */
export type ExpenseApiUpdateStyle = 'expense_object' | 'id_and_data'

export function inferExpenseApiUpdateStyle(apiSource?: string): ExpenseApiUpdateStyle {
  if (!apiSource?.trim()) return 'expense_object'

  if (
    /function\s+updateExpense\s*\(\s*[^)]*,\s*[^,)]+,\s*[^)]+\)/.test(apiSource)
  ) {
    return 'id_and_data'
  }

  if (
    /function\s+updateExpense\s*\([^)]*,\s*(?:updated|expense)\s*:\s*Expense\b/.test(
      apiSource
    )
  ) {
    return 'expense_object'
  }

  return 'expense_object'
}

/** handleSubmit body lines (inside useCallback) calling expenseApi.* */
export function buildExpenseApiSubmitBlock(style: ExpenseApiUpdateStyle): string {
  if (style === 'id_and_data') {
    const payload = `{
          title: expense.title,
          amount: expense.amount,
          category: expense.category,
          date: expense.date,
          notes: expense.notes,
        }`
    return `    const exists = expenses.some((e) => e.id === expense.id)
    const payload = ${payload}
    const next = exists
      ? expenseApi.updateExpense(expenses, expense.id, payload)
      : expenseApi.addExpense(expenses, payload)`
  }

  return `    const exists = expenses.some((e) => e.id === expense.id)
    const next = exists
      ? expenseApi.updateExpense(expenses, expense)
      : expenseApi.addExpense(expenses, expense)`
}
