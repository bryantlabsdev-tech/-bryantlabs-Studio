import { describe, expect, it } from 'vitest'
import {
  inferAuthScreenCallbackProp,
  inferAuthSessionGetter,
  inferEntryFormSubmitProp,
  authScreenPassesAuthUser,
} from '@/lib/agent/greenfield-component-wiring'

const AUTH_SCREEN = `interface AuthScreenProps {
  onLogin: (user: AuthUser) => void;
}
`

const ENTRY_FORM = `interface EntryFormProps {
  onSave: (expense: Expense) => void;
  editingExpense: Expense | null;
  onCancelEdit: () => void;
}
`

const AUTH_LIB = `export function getSession(): AuthUser | null { return null }
`

describe('greenfield-component-wiring', () => {
  it('reads AuthScreen and EntryForm callback prop names', () => {
    expect(inferAuthScreenCallbackProp(AUTH_SCREEN)).toBe('onLogin')
    expect(authScreenPassesAuthUser(AUTH_SCREEN)).toBe(true)
    expect(inferEntryFormSubmitProp(ENTRY_FORM)).toBe('onSave')
    expect(inferAuthSessionGetter(AUTH_LIB)).toBe('getSession')
  })
})
