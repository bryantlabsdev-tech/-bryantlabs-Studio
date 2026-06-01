import { describe, expect, it } from 'vitest'
import {
  buildExpenseApiSubmitBlock,
  inferExpenseApiUpdateStyle,
} from '@/lib/agent/expense-api-wiring'

const API_ID_AND_DATA = `
export function updateExpense(expenses: Expense[], id: string, data: Omit<Expense, 'id'>): Expense[] {
  return expenses
}
export function addExpense(expenses: Expense[], data: Omit<Expense, 'id'>): Expense[] {
  return expenses
}
`

const API_EXPENSE_OBJECT = `
export function addExpense(expenses: Expense[], expense: Expense): Expense[] {
  return expenses
}
export function updateExpense(expenses: Expense[], updated: Expense): Expense[] {
  return expenses
}
`

describe('expense-api-wiring', () => {
  it('detects id + data update style', () => {
    expect(inferExpenseApiUpdateStyle(API_ID_AND_DATA)).toBe('id_and_data')
    expect(buildExpenseApiSubmitBlock('id_and_data')).toContain(
      'updateExpense(expenses, expense.id, payload)'
    )
  })

  it('detects full expense update style', () => {
    expect(inferExpenseApiUpdateStyle(API_EXPENSE_OBJECT)).toBe('expense_object')
    expect(buildExpenseApiSubmitBlock('expense_object')).toContain(
      'updateExpense(expenses, expense)'
    )
    expect(buildExpenseApiSubmitBlock('expense_object')).toContain(
      'addExpense(expenses, expense)'
    )
  })
})
