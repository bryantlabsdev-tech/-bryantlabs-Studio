import { describe, expect, it } from 'vitest'
import { buildAppAssemblyPlan } from '@/lib/agent/app-tsx-assembly-plan'
import { validateIntegratedGreenfieldApp } from '@/lib/agent/app-tsx-assembly-validation'

const EXPENSE_PLANNED = [
  'src/types/index.ts',
  'src/components/EntryForm.tsx',
  'src/components/ItemTable.tsx',
  'src/components/SummaryPanel.tsx',
  'src/components/DetailPanel.tsx',
  'src/App.tsx',
]

describe('validateIntegratedGreenfieldApp', () => {
  it('rejects prop-less component mounts', () => {
    const plan = buildAppAssemblyPlan(EXPENSE_PLANNED)!
    const unwired = `
import DetailPanel from './components/DetailPanel'
import EntryForm from './components/EntryForm'
export default function App() {
  return <main><DetailPanel /><EntryForm /></main>
}
`
    const result = validateIntegratedGreenfieldApp(unwired, plan)
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.includes('without required props'))).toBe(true)
  })
})
