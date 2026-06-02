import { describe, expect, it } from 'vitest'
import {
  extractLargestTsxBlock,
  removeLeadingProse,
  removeTrailingProse,
  sanitizeAndExtractTsx,
} from '@/lib/agent/full-regeneration/sanitize'

describe('extractLargestTsxBlock', () => {
  it('keeps all import lines before export default function App', () => {
    const source = `import { useState } from 'react'
import type { Expense } from './types'
import EntryForm from './components/EntryForm'
import SummaryPanel from './components/SummaryPanel'

export default function App() {
  return <SummaryPanel expenses={[]} />
}
`
    const extracted = extractLargestTsxBlock(source)
    expect(extracted).toContain("import type { Expense }")
    expect(extracted).toContain('import EntryForm')
    expect(extracted).toContain('export default function App')
  })

  it('keeps interface and type declarations between imports and export default', () => {
    const source = `import type { Expense } from '../types'

export interface SummaryPanelProps {
  expenses: Expense[]
}

type MonthTotals = { [month: string]: number }

export default function SummaryPanel({ expenses }: SummaryPanelProps) {
  const t: MonthTotals = {}
  return <section>{expenses.length}</section>
}
`
    const extracted = extractLargestTsxBlock(source)
    expect(extracted).toContain("import type { Expense }")
    expect(extracted).toContain('export interface SummaryPanelProps')
    expect(extracted).toContain('type MonthTotals')
    expect(extracted).toContain('export default function SummaryPanel')
    const { content } = sanitizeAndExtractTsx(source)
    expect(content).toContain('export interface SummaryPanelProps')
    expect(content).toContain('type MonthTotals')
  })

  it('matches imports when a blank line precedes export default', () => {
    const source = `import { useState } from 'react'
import DetailPanel from './components/DetailPanel'

export default function App() {
  return null
}
`
    expect(extractLargestTsxBlock(source)).toContain('import DetailPanel')
  })

  it('sanitize preserves multi-import App modules', () => {
    const source = `import { useState } from 'react'
import DetailPanel from './components/DetailPanel'

export default function App() {
  return <DetailPanel expense={null} onClose={() => {}} onEdit={() => {}} onDelete={() => {}} />
}
`
    const afterTrailing = removeTrailingProse(source)
    expect(afterTrailing, 'trailing prose must not strip imports').toContain(
      'import DetailPanel'
    )
    const afterLeading = removeLeadingProse(afterTrailing)
    expect(afterLeading).toContain('import DetailPanel')
    const extracted = extractLargestTsxBlock(afterLeading)
    expect(extracted).toContain('import DetailPanel')
    const { content } = sanitizeAndExtractTsx(source)
    expect(content).toContain('import DetailPanel')
  })
})
