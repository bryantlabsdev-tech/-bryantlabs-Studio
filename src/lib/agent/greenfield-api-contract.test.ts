import { describe, expect, it } from 'vitest'
import {
  inferGreenfieldApiMode,
  validateGreenfieldApiModule,
} from '@/lib/agent/greenfield-api-contract'

describe('greenfield-api-contract', () => {
  it('detects sync localStorage api', () => {
    const api = `export function loadExpenses() { return [] }
export function saveExpenses(e: Expense[]) { localStorage.setItem('x', JSON.stringify(e)) }`
    expect(inferGreenfieldApiMode(api)).toBe('sync_local')
  })

  it('detects async rest mock api', () => {
    const api = `export async function fetchExpenses() { return [] }
export async function createExpense(data: Omit<Expense, 'id'>) { return {} as Expense }`
    expect(inferGreenfieldApiMode(api)).toBe('async_rest')
  })

  it('rejects async mock when objective expects localStorage', () => {
    const api = `export async function fetchExpenses() { return [] }`
    const errors = validateGreenfieldApiModule(
      api,
      'Expense tracker with localStorage persistence'
    )
    expect(errors.some((e) => e.includes('async_mock'))).toBe(true)
  })
})
