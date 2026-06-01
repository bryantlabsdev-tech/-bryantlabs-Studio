import { describe, expect, it } from 'vitest'
import {
  isAppTs2652Diagnostic,
  normalizeConflictingAppDeclarations,
  prepareAppEntryDeclarations,
  repairAppTs2652Content,
  removeExportDefaultFunctionAppBlocks,
  scanAppDeclarations,
  validateAppDeclarations,
} from '@/lib/agent/app-tsx-declarations'
import { validateAppEntryTsxFullContent as validateEntry } from '@/lib/agent/app-tsx-full-content'
import type { StructuredDiagnostic } from '@/types/agent-run'

const APP_PATH = 'src/App.tsx'

/** Exact TS2652 pattern: const App + export default function App */
const TS2652_DUPLICATE = `import React, { useState } from 'react'

const App: React.FC = () => {
  const [display, setDisplay] = useState('0')
  return (
    <div className="calc-shell">
      <output>{display}</output>
    </div>
  )
}

export default function App() {
  const [display, setDisplay] = useState('0')
  return (
    <div className="duplicate">
      <output>{display}</output>
    </div>
  )
}
`

const VALID_DEFAULT_FUNCTION = `import { useState } from 'react'

export default function App() {
  const [display, setDisplay] = useState('0')
  return <div>{display}</div>
}
`

const VALID_CONST_EXPORT = `import { useState } from 'react'

const App = () => {
  const [display, setDisplay] = useState('0')
  return <div>{display}</div>
}

export default App
`

const VALID_FUNCTION_EXPORT = `import { useState } from 'react'

function App() {
  const [display, setDisplay] = useState('0')
  return <div>{display}</div>
}

export default App
`

describe('scanAppDeclarations', () => {
  it('detects const App + export default function App (TS2652 case)', () => {
    const scan = scanAppDeclarations(TS2652_DUPLICATE)
    expect(scan.constApp).toBe(1)
    expect(scan.exportDefaultFunctionApp).toBe(1)
  })
})

describe('normalizeConflictingAppDeclarations', () => {
  it('converts const App + export default function App to export default App', () => {
    const { content, normalized } = normalizeConflictingAppDeclarations(TS2652_DUPLICATE)
    expect(normalized).toBe(true)
    expect(content).toContain('const App')
    expect(content).not.toMatch(/export\s+default\s+function\s+App\s*\(/)
    expect(content).toMatch(/export\s+default\s+App\b/)
    const v = validateAppDeclarations(content)
    expect(v.ok).toBe(true)
    expect(v.pattern).toBe('const_then_default')
  })
})

describe('validateAppDeclarations', () => {
  it('accepts export default function App only (pattern A)', () => {
    const v = validateAppDeclarations(VALID_DEFAULT_FUNCTION)
    expect(v.ok).toBe(true)
    expect(v.pattern).toBe('default_function')
  })

  it('accepts const App + export default App (pattern C)', () => {
    const v = validateAppDeclarations(VALID_CONST_EXPORT)
    expect(v.ok).toBe(true)
    expect(v.pattern).toBe('const_then_default')
  })

  it('accepts function App + export default App (pattern B)', () => {
    const v = validateAppDeclarations(VALID_FUNCTION_EXPORT)
    expect(v.ok).toBe(true)
    expect(v.pattern).toBe('declare_then_default')
  })

  it('rejects const App mixed with export default function App before normalize', () => {
    const v = validateAppDeclarations(TS2652_DUPLICATE)
    expect(v.ok).toBe(false)
    expect(v.errors.some((e) => /TS2652|const App|export default function/i.test(e))).toBe(true)
  })
})

describe('prepareAppEntryDeclarations', () => {
  it('auto-normalizes TS2652 duplicate before apply validation', () => {
    const prep = prepareAppEntryDeclarations(TS2652_DUPLICATE)
    expect(prep.errors).toHaveLength(0)
    expect(prep.steps.some((s) => s.includes('removed_export_default_function'))).toBe(true)
  })
})

describe('validateAppEntryTsxFullContent integration', () => {
  it('rejects TS2652 duplicate App without normalization path', () => {
    const direct = validateAppDeclarations(TS2652_DUPLICATE)
    expect(direct.ok).toBe(false)
  })

  it('accepts TS2652 source after prepareAppEntryDeclarations via full validator', () => {
    const result = validateEntry(APP_PATH, TS2652_DUPLICATE)
    expect(result.ok).toBe(true)
    expect(result.content).not.toMatch(/export\s+default\s+function\s+App\s*\(/)
    expect(result.steps.some((s) => s.includes('removed_export_default_function'))).toBe(true)
  })
})

describe('removeExportDefaultFunctionAppBlocks', () => {
  it('removes only the export default function App block', () => {
    const { content, removed } = removeExportDefaultFunctionAppBlocks(TS2652_DUPLICATE)
    expect(removed).toBe(1)
    expect(content).toContain('const App')
    expect(content).not.toContain('duplicate')
  })
})

describe('repairAppTs2652Content', () => {
  it('repairs TS2652 duplicate content', () => {
    const r = repairAppTs2652Content(TS2652_DUPLICATE)
    expect(r.errors).toHaveLength(0)
    expect(r.repaired).toBe(true)
    expect(r.content).toMatch(/export\s+default\s+App\b/)
  })
})

describe('isAppTs2652Diagnostic', () => {
  it('matches exact TS2652 message', () => {
    const d: StructuredDiagnostic = {
      id: '1',
      file: 'src/App.tsx',
      line: 3,
      tsCode: 'TS2652',
      severity: 'error',
      message: "Merged declaration 'App' cannot include a default export declaration.",
      source: 'build',
      raw: '',
    }
    expect(isAppTs2652Diagnostic(d)).toBe(true)
  })
})

describe('typescript repair classification', () => {
  it('classifies TS2652 as duplicate_declaration', async () => {
    const { classifyTsRepairDiagnostic } = await import(
      '@/lib/agent/diagnostics/typescript-repair-strategy'
    )
    const c = classifyTsRepairDiagnostic({
      id: '1',
      file: 'src/App.tsx',
      tsCode: 'TS2652',
      severity: 'error',
      message: "Merged declaration 'App' cannot include a default export declaration.",
      source: 'build',
      raw: '',
    })
    expect(c.kind).toBe('duplicate_declaration')
    expect(c.symbol).toBe('App')
  })
})
