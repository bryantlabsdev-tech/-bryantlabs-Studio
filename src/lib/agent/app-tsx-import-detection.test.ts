import { describe, expect, it } from 'vitest'
import { hasImportFromModule } from '@/lib/agent/app-tsx-import-detection'

describe('hasImportFromModule', () => {
  it('recognizes default import DetailPanel from ./components/DetailPanel', () => {
    const src = `import DetailPanel from './components/DetailPanel'
export default function App() {
  return <DetailPanel />
}`
    expect(hasImportFromModule(src, 'DetailPanel', ['./components/DetailPanel'])).toBe(
      true
    )
  })

  it('recognizes named type import from ./types', () => {
    const src = `import type { Expense } from './types'`
    expect(hasImportFromModule(src, 'Expense', ['./types'])).toBe(true)
  })
})
