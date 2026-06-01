import { describe, expect, it } from 'vitest'
import {
  mergeStubContractsOverComponents,
  validateAppAgainstProjectLibs,
  validateTypesModuleForPlan,
} from '@/lib/agent/greenfield-lib-signature-validation'

const API = `export function loadExpenses() { return [] }
export function saveExpenses(e: unknown) {}
`

const TYPES = `export interface Expense { id: string; title: string; amount: number; category: string; date: string }
`

const ITEM_TABLE = `interface ItemTableProps {
  expenses: Expense[]
  onEdit: (e: Expense) => void
  onDelete: (id: string) => void
}
export default function ItemTable() { return null }
`

describe('greenfield-lib-signature-validation', () => {
  it('flags getExpenses when api exports loadExpenses', () => {
    const app = `import { getExpenses, saveExpenses } from './lib/api'
export default function App() { getExpenses() }`
    const errors = validateAppAgainstProjectLibs(app, {
      'src/lib/api.ts': API,
    })
    expect(errors.some((e) => e.includes('loadExpenses'))).toBe(true)
  })

  it('flags onSelect on ItemTable', () => {
    const app = `export default function App() {
  return <ItemTable expenses={[]} onSelect={() => {}} onEdit={() => {}} onDelete={() => {}} />
}`
    const errors = validateAppAgainstProjectLibs(app, {
      'src/lib/api.ts': API,
      'src/components/ItemTable.tsx': ITEM_TABLE,
    })
    expect(errors.some((e) => e.includes('onSelect'))).toBe(true)
  })

  it('mergeStubContractsOverComponents overwrites enhanced component sources', () => {
    const stub = `export interface AuthScreenProps { onLogin: (user: AuthUser) => void }
export default function AuthScreen() { return null }`
    const enhanced = stub.replace(
      'onLogin: (user: AuthUser) => void',
      'onLoginSuccess: (user: AuthUser) => void'
    )
    const merged = mergeStubContractsOverComponents(
      { 'src/components/AuthScreen.tsx': enhanced },
      { 'src/components/AuthScreen.tsx': stub }
    )
    expect(merged?.['src/components/AuthScreen.tsx']).toContain('onLogin:')
    expect(merged?.['src/components/AuthScreen.tsx']).not.toContain('onLoginSuccess:')
  })

  it('requires AuthUser on types when auth is planned', () => {
    const errors = validateTypesModuleForPlan(TYPES, {
      entityType: 'Expense',
      requiresAuthUser: true,
    })
    expect(errors.some((e) => e.includes('AuthUser'))).toBe(true)
  })
})
