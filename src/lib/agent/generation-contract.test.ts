import { describe, expect, it } from 'vitest'
import {
  buildContractRetryValidationErrors,
  buildGenerationContract,
  formatGenerationContractPromptBlock,
  validateGeneratedFileAgainstContract,
} from '@/lib/agent/generation-contract'
import type { DynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'

function mockBlueprint(paths: string[]): DynamicAppBlueprint {
  return {
    purpose: 'p',
    displayName: 'Expense Tracker',
    screens: ['main'],
    files: paths.map((path) => ({ path, role: 'component', label: path })),
    features: [],
    dataModelNotes: [],
    storage: 'localStorage',
    styling: { mobileFirst: true, darkTheme: true },
    verificationChecks: [],
    allPaths: paths,
    verificationKeywords: [],
    stackTemplate: 'react-vite',
    planId: 'expense_tracker',
    promptFeatureCount: 3,
    estimatedComplexity: 'medium',
    complexityScore: 'small',
    recommendedFileCount: 5,
    estimatedScreens: 1,
    estimatedFeatures: 3,
    fileJustifications: {},
    plannerValidationPassed: true,
  }
}

describe('generation-contract', () => {
  it('builds expense contract with shared type module', () => {
    const contract = buildGenerationContract(
      'Build an expense tracker app from scratch',
      mockBlueprint(['src/types/index.ts', 'src/lib/csv.ts']),
      ['src/App.tsx', 'src/types/index.ts', 'src/lib/csv.ts']
    )
    expect(contract.entityType).toBe('Expense')
    expect(contract.typeModulePath).toBe('src/types/index.ts')
    expect(contract.utilitySignatures.exportToCSVArity).toBe(1)
    expect(formatGenerationContractPromptBlock(contract)).toContain(
      'Canonical entity type: Expense'
    )
    expect(formatGenerationContractPromptBlock(contract)).toContain(
      'GREENFIELD GENERATION POLICY'
    )
  })

  it('rejects shadcn imports via contract validation', () => {
    const contract = buildGenerationContract(
      'Build an expense tracker app from scratch',
      mockBlueprint(['src/types/index.ts']),
      ['src/types/index.ts', 'src/components/Form.tsx']
    )
    const errors = validateGeneratedFileAgainstContract(
      'src/components/Form.tsx',
      "import { Button } from '@/components/ui/button'\nexport function Form() { return null }\n",
      contract
    )
    expect(errors.some((e) => e.includes('shadcn'))).toBe(true)
  })

  it('flags known contract mismatches from generated files', () => {
    const contract = buildGenerationContract(
      'Build an expense tracker app from scratch',
      mockBlueprint(['src/types/index.ts', 'src/lib/csv.ts']),
      ['src/types/index.ts', 'src/lib/csv.ts']
    )

    const entryFormErrors = validateGeneratedFileAgainstContract(
      'src/components/EntryForm.tsx',
      "import { Entry } from '../types'\n",
      contract
    )
    expect(entryFormErrors[0]).toContain('entity_type')

    const apiErrors = validateGeneratedFileAgainstContract(
      'src/lib/api.ts',
      "import { Expense } from './types'\n",
      contract
    )
    expect(apiErrors[0]).toContain('types_import_path')

    const asyncApiErrors = validateGeneratedFileAgainstContract(
      'src/lib/api.ts',
      'export async function fetchExpenses() { return [] }\n',
      contract
    )
    expect(asyncApiErrors.some((e) => e.includes('async_mock'))).toBe(true)

    const summaryErrors = validateGeneratedFileAgainstContract(
      'src/components/SummaryPanel.tsx',
      "exportToCSV(expenses, 'expenses.csv')\n",
      contract
    )
    expect(summaryErrors[0]).toContain('exportToCSV_arity')

    const typesErrors = validateGeneratedFileAgainstContract(
      'src/types/index.ts',
      "export type Entry = { id: string }\n",
      contract
    )
    expect(typesErrors[0]).toContain('greenfield_types_missing_entity')
  })

  it('handles child-project-prefixed paths in contract checks', () => {
    const contract = buildGenerationContract(
      'Build an expense tracker app from scratch',
      mockBlueprint(['projects/abc/src/types/index.ts', 'projects/abc/src/lib/csv.ts']),
      ['projects/abc/src/types/index.ts', 'projects/abc/src/lib/csv.ts']
    )
    expect(contract.typeModulePath).toBe('src/types/index.ts')
    expect(contract.utilitySignatures.exportToCSVArity).toBe(1)

    const apiErrors = validateGeneratedFileAgainstContract(
      'projects/abc/src/lib/api.ts',
      "import { Expense } from './types'\n",
      contract
    )
    expect(apiErrors[0]).toContain('types_import_path')
  })

  it('builds targeted retry hints for contract mismatches', () => {
    const contract = buildGenerationContract(
      'Build an expense tracker app from scratch',
      mockBlueprint(['src/types/index.ts', 'src/lib/csv.ts']),
      ['src/types/index.ts', 'src/lib/csv.ts']
    )
    const hints = buildContractRetryValidationErrors(
      'src/lib/api.ts',
      [
        'contract_mismatch_entity_type: expected Expense, found Entry import',
        'contract_mismatch_types_import_path: src/lib files must import shared types from src/types/index.ts',
      ],
      contract
    )
    expect(hints.join('\n')).toContain('CONTRACT RETRY TARGET: src/lib/api.ts')
    expect(hints.join('\n')).toContain('Use canonical entity type: Expense')
    expect(hints.join('\n')).toContain('Fix ONLY these contract mismatches')
  })
})
