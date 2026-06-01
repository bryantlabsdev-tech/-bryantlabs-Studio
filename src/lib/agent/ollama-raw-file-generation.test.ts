import { describe, expect, it } from 'vitest'
import {
  buildOllamaRawSingleFileChatMessages,
  buildOllamaRawSingleFileUserPrompt,
  buildOllamaRawSingleFileStreamOptions,
  extractOllamaRawSingleFileContent,
  looksLikeBundleJsonResponse,
  OLLAMA_RAW_SINGLE_FILE_SYSTEM_PROMPT,
  shouldUseOllamaSingleFileRawMode,
  sortPathsShellFirst,
  validateOllamaRawFileContent,
} from '@/lib/agent/ollama-raw-file-generation'
import type { DynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'

const blueprint: DynamicAppBlueprint = {
  purpose: 'Test app',
  features: ['list'],
  storage: 'local',
  files: [
    { path: 'src/App.tsx', role: 'app', label: 'Root component' },
    { path: 'src/lib/storage.ts', role: 'lib', label: 'Storage helpers' },
  ],
  verification: [],
}

describe('ollama-raw-file-generation', () => {
  it('enables raw mode only for single-file Ollama', () => {
    expect(shouldUseOllamaSingleFileRawMode('ollama', 1)).toBe(true)
    expect(shouldUseOllamaSingleFileRawMode('ollama', 3)).toBe(false)
    expect(shouldUseOllamaSingleFileRawMode('gemini', 1)).toBe(false)
  })

  it('raw stream options omit JSON / multi-file flags', () => {
    const opts = buildOllamaRawSingleFileStreamOptions({
      aiProvider: 'ollama',
    } as never)
    expect(opts.format).toBeUndefined()
    expect(opts.multiFile).toBe(false)
    expect(opts.broadRebuild).toBe(false)
  })

  it('raw prompt avoids bundle/json vocabulary in user message', () => {
    const prompt = buildOllamaRawSingleFileUserPrompt(
      'src/lib/storage.ts',
      'Build app',
      'Storage helpers (lib)'
    )
    expect(prompt).toContain('Target path: src/lib/storage.ts')
    expect(prompt).toContain('File role: Storage helpers (lib)')
    expect(prompt.toLowerCase()).not.toContain('bundle')
    expect(prompt.toLowerCase()).not.toContain('multi-file')
    expect(prompt).not.toMatch(/"files"\s*:/)
  })

  it('includes validation errors when provided', () => {
    const prompt = buildOllamaRawSingleFileUserPrompt(
      'src/lib/storage.ts',
      'Build app',
      'Storage helpers (lib)',
      true,
      'SHARED CONTRACT BLOCK',
      ['contract_mismatch_entity_type: expected Expense']
    )
    expect(prompt).toContain('Fix these validation errors:')
    expect(prompt).toContain('contract_mismatch_entity_type')
  })

  it('system prompt is raw-source-only', () => {
    const messages = buildOllamaRawSingleFileChatMessages(
      'src/lib/storage.ts',
      'Build app',
      blueprint
    )
    expect(messages[0]?.content).toBe(OLLAMA_RAW_SINGLE_FILE_SYSTEM_PROMPT)
    expect(messages[1]?.content).toContain('src/lib/storage.ts')
  })

  it('detects bundle JSON responses', () => {
    expect(looksLikeBundleJsonResponse('{ "files": [ { "path": "x" }')).toBe(true)
    expect(
      looksLikeBundleJsonResponse('export const x = 1\n')
    ).toBe(false)
  })

  it('extracts TSX from markdown fence', () => {
    const raw = '```tsx\nexport default function App() { return <div /> }\n```'
    const content = extractOllamaRawSingleFileContent(raw, 'src/App.tsx')
    expect(content).toContain('export default function App')
    expect(content).not.toContain('```')
  })

  it('validates TSX with export', () => {
    const raw = `import React from 'react'\nexport default function App() {\n  return <div className="app" />\n}\n`
    const v = validateOllamaRawFileContent('src/App.tsx', raw, 'Build UI')
    expect(v.ok).toBe(true)
    expect(v.content).toContain('export default')
  })

  it('rejects bundle-shaped raw output', () => {
    const raw = '{ "files": [ { "path": "src/App.tsx", "content": "export default function App() {}" } ] }'
    const v = validateOllamaRawFileContent('src/App.tsx', raw, 'Build UI')
    expect(v.ok).toBe(false)
    expect(v.errors).toContain('ollama_raw_mode_returned_bundle')
  })

  it('accepts CSS content', () => {
    const v = validateOllamaRawFileContent(
      'src/index.css',
      'body { margin: 0; }\n.app { padding: 1rem; }\n',
      'styles'
    )
    expect(v.ok).toBe(true)
  })

  it('merges duplicate top-level :root and ignores nested @media :root', () => {
    const raw = `\`\`\`css
* { box-sizing: border-box; }
:root { --a: 1; }
@media (max-width: 800px) {
  :root { --a: 2; }
}
:root { --b: 2; }
body { margin: 0; }
body { padding: 0; }
html { height: 100%; }
\`\`\``
    const v = validateOllamaRawFileContent('src/index.css', raw, 'styles')
    expect(v.ok).toBe(true)
    expect(v.errors.some((e) => e.startsWith('css_repaired:'))).toBe(true)
  })

  it('wraps JSX-only App.tsx bodies', () => {
    const raw = '<div className="app"><h1>Tracker</h1></div>'
    const v = validateOllamaRawFileContent('src/App.tsx', raw, 'Build UI')
    expect(v.ok).toBe(true)
    expect(v.content).toMatch(/export default function App/)
  })

  it('sorts shell paths before components', () => {
    const sorted = sortPathsShellFirst([
      'src/components/EntryForm.tsx',
      'src/index.css',
      'src/App.tsx',
      'src/lib/api.ts',
    ])
    expect(sorted[0]).toBe('src/App.tsx')
    expect(sorted[1]).toBe('src/index.css')
  })
})
