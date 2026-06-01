import { describe, expect, it } from 'vitest'
import {
  formatGreenfieldGenerationPolicyBlock,
  validateGreenfieldGenerationPolicy,
} from '@/lib/agent/greenfield-generation-policy'
import type { GenerationContract } from '@/lib/agent/generation-contract'

const expenseContract: GenerationContract = {
  typeModulePath: 'src/types/index.ts',
  entityType: 'Expense',
  entityFields: ['id', 'title', 'amount', 'category', 'date'],
  plannedPaths: ['src/App.tsx', 'src/types/index.ts', 'src/components/ExpenseForm.tsx'],
  utilitySignatures: {},
}

describe('greenfield-generation-policy', () => {
  it('prompt block forbids shadcn and lists entity fields', () => {
    const block = formatGreenfieldGenerationPolicyBlock(
      expenseContract,
      expenseContract.plannedPaths!
    )
    expect(block).toContain('NO shadcn')
    expect(block).toContain('Expense')
    expect(block).toContain('title')
  })

  it('rejects shadcn and alternate entity types', () => {
    const shadcn = validateGreenfieldGenerationPolicy(
      'src/components/ExpenseForm.tsx',
      "import { Button } from '@/components/ui/button'\n",
      expenseContract
    )
    expect(shadcn[0]).toContain('shadcn')

    const altType = validateGreenfieldGenerationPolicy(
      'src/components/ExpenseForm.tsx',
      'type FormState = ExpenseFormData\n',
      expenseContract
    )
    expect(altType[0]).toContain('ExpenseFormData')

    const extraPkg = validateGreenfieldGenerationPolicy(
      'src/App.tsx',
      "import { format } from 'date-fns'\n",
      expenseContract
    )
    expect(extraPkg[0]).toContain('forbidden_npm_import')
  })

  it('requires canonical fields on types module', () => {
    const missingTitle = validateGreenfieldGenerationPolicy(
      'src/types/index.ts',
      `export interface Expense { id: string; amount: number; category: string; date: string }\n`,
      expenseContract
    )
    expect(missingTitle.some((e) => e.includes('title'))).toBe(true)
  })

  it('allows lucide-react imports', () => {
    const errs = validateGreenfieldGenerationPolicy(
      'src/App.tsx',
      "import { Plus } from 'lucide-react'\n",
      expenseContract
    )
    expect(errs).toEqual([])
  })
})
