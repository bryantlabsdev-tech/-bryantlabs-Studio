/** How src/lib/api.ts is shaped for greenfield expense apps. */
export type GreenfieldApiMode = 'sync_local' | 'async_rest' | 'unknown'

export function inferGreenfieldApiMode(apiSource?: string): GreenfieldApiMode {
  if (!apiSource?.trim()) return 'unknown'

  if (
    /export\s+function\s+loadExpenses\b/.test(apiSource) ||
    /export\s+function\s+saveExpenses\b/.test(apiSource)
  ) {
    return 'sync_local'
  }

  if (
    /export\s+(?:async\s+)?function\s+fetchExpenses\b/.test(apiSource) ||
    /export\s+const\s+fetchExpenses\b/.test(apiSource) ||
    /export\s+async\s+function\s+createExpense\b/.test(apiSource)
  ) {
    return 'async_rest'
  }

  if (
    /export\s+function\s+addExpense\b/.test(apiSource) &&
    /export\s+function\s+updateExpense\b/.test(apiSource) &&
    /localStorage/i.test(apiSource)
  ) {
    return 'sync_local'
  }

  return 'unknown'
}

export function objectiveExpectsLocalPersistence(objective: string): boolean {
  const t = objective.toLowerCase()
  if (
    /\b(?:localstorage|local\s+storage|persist|save\s+to\s+storage)\b/i.test(t)
  ) {
    return true
  }
  if (/\bexpense\s+tracker\b/.test(t) && !/\b(?:backend|api\s+server)\b/.test(t)) {
    return true
  }
  return false
}

export function validateGreenfieldApiModule(
  content: string,
  objective: string
): string[] {
  const errors: string[] = []
  const mode = inferGreenfieldApiMode(content)

  if (/\/from\s+['"]\.\/types['"]/.test(content)) {
    errors.push(
      'greenfield_api_types_import: src/lib/api.ts must import from ../types or ../types/index'
    )
  }

  if (objectiveExpectsLocalPersistence(objective)) {
    if (mode === 'async_rest') {
      errors.push(
        'greenfield_api_async_mock: use synchronous localStorage helpers (loadExpenses, saveExpenses, addExpense, updateExpense, deleteExpense) — not async fetchExpenses/createExpense mocks'
      )
    }
    if (mode === 'sync_local') {
      if (!/export\s+function\s+loadExpenses\b/.test(content)) {
        errors.push('greenfield_api_missing_load: export function loadExpenses()')
      }
      if (!/export\s+function\s+saveExpenses\b/.test(content)) {
        errors.push('greenfield_api_missing_save: export function saveExpenses(expenses)')
      }
    }
    if (mode === 'unknown') {
      errors.push(
        'greenfield_api_unknown_shape: export loadExpenses/saveExpenses for localStorage persistence'
      )
    }
  }

  return errors
}
