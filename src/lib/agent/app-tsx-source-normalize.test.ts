import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ide/files', () => ({
  readProjectFile: vi.fn(async () => ({ content: '' })),
}))

vi.mock('@/lib/agent/bundle-file-apply', () => ({
  applyGreenfieldBundleFile: vi.fn(async () => ({
    ok: true,
    patch: { id: 'p1', path: 'src/App.tsx', hunks: [], summary: 'test' },
  })),
}))
import { normalizeConcatenatedModuleSource } from '@/lib/agent/app-tsx-source-normalize'
import { validateOllamaRawFileContent } from '@/lib/agent/ollama-raw-file-generation'
import {
  finalizeGreenfieldAppIntegration,
  shouldRunGreenfieldAppAssembly,
} from '@/lib/agent/app-tsx-assembly'

describe('normalizeConcatenatedModuleSource', () => {
  it('splits semicolon-separated imports onto new lines', () => {
    const oneLine =
      "import { useState } from 'react'; import type { Expense } from './types'; export default function App() { return null }"
    const out = normalizeConcatenatedModuleSource(oneLine)
    expect(out).toMatch(/import \{ useState \} from 'react';\s*\n/)
    expect(out).toContain("import type { Expense } from './types'")
  })
})

describe('shouldRunGreenfieldAppAssembly', () => {
  const planned = [
    'src/types/index.ts',
    'src/components/EntryForm.tsx',
    'src/components/DetailPanel.tsx',
    'src/App.tsx',
  ]

  it('runs when App.tsx is missing but components are applied', () => {
    expect(
      shouldRunGreenfieldAppAssembly({
        plannedPaths: planned,
        appliedPaths: planned.filter((p) => p !== 'src/App.tsx'),
        appEntryContent: null,
        appPath: 'src/App.tsx',
      })
    ).toBe(true)
  })

  it('skips when components are not applied yet', () => {
    expect(
      shouldRunGreenfieldAppAssembly({
        plannedPaths: planned,
        appliedPaths: ['src/types/index.ts'],
        appEntryContent: null,
        appPath: 'src/App.tsx',
      })
    ).toBe(false)
  })
})

describe('finalizeGreenfieldAppIntegration when App missing', () => {
  it('assembles App and completes greenfield', async () => {
    const planned = [
      'src/types/index.ts',
      'src/lib/api.ts',
      'src/components/EntryForm.tsx',
      'src/components/SummaryPanel.tsx',
      'src/components/ItemTable.tsx',
      'src/components/DetailPanel.tsx',
      'src/App.tsx',
      'src/index.css',
    ]
    const contents = new Map<string, string>()
    for (const p of planned) {
      if (p === 'src/App.tsx') continue
      if (p.includes('/components/')) {
        const name = p.split('/').pop()!.replace('.tsx', '')
        contents.set(p, `export default function ${name}() { return null }`)
      } else if (p === 'src/types/index.ts') {
        contents.set(p, 'export type Expense = { id: string }')
      } else {
        contents.set(p, 'export {}')
      }
    }

    const applied = planned.filter((p) => p !== 'src/App.tsx')
    const result = await finalizeGreenfieldAppIntegration({
      plannedPaths: planned,
      appliedPaths: applied,
      failures: [{ path: 'src/App.tsx', reason: 'single_file_parse_failed' }],
      fileContentsByPath: contents,
      projectId: 'p',
      sessionId: 's',
      objective: 'Build expense tracker',
      settings: {} as import('@/types').AppSettings,
      allowDiskApply: true,
    })

    expect(result.assemblyAttempted).toBe(true)
    expect(result.assemblySucceeded).toBe(true)
    expect(result.completion.complete).toBe(true)
    expect(result.completion.appliedPaths).toContain('src/App.tsx')
  })
})
