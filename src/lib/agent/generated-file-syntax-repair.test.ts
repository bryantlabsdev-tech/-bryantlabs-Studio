import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  classifyGeneratedFileSyntaxRepairReason,
  isGeneratedFileSyntaxRepairable,
  validateGeneratedFileSyntax,
  buildGeneratedFileSyntaxRepairPrompt,
  repairGeneratedFileSyntax,
  GENERATED_FILE_SYNTAX_REPAIR_FAILED,
} from '@/lib/agent/generated-file-syntax-repair'

vi.mock('@/lib/agent/agent-ai', () => ({
  completeChatForAgent: vi.fn(),
}))

vi.mock('@/lib/agent/bundle-file-apply', () => ({
  applyGreenfieldBundleFile: vi.fn(),
}))

vi.mock('@/lib/agent/broad-ui-direct-generation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/agent/broad-ui-direct-generation')>()
  return {
    ...actual,
    fetchRawFileContent: vi.fn(),
  }
})

import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { applyGreenfieldBundleFile } from '@/lib/agent/bundle-file-apply'
import { fetchRawFileContent } from '@/lib/agent/broad-ui-direct-generation'

const BROKEN_ENTRY_FORM = `export default function EntryForm() {
  return (
    <HTMLFormElement>
      <input name="amount" />
    </HTMLFormElement>
  )
}
`

const FIXED_ENTRY_FORM = `export default function EntryForm() {
  return (
    <form>
      <input name="amount" />
    </form>
  )
}
`

describe('generated-file-syntax-repair', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('detects JSX unclosed tag errors as repairable', () => {
    expect(
      isGeneratedFileSyntaxRepairable(
        "JSX element 'HTMLFormElement' has no corresponding closing tag"
      )
    ).toBe(true)
    expect(classifyGeneratedFileSyntaxRepairReason([
      "JSX element 'HTMLFormElement' has no corresponding closing tag",
    ])).toBe('jsx_unclosed_tag')
  })

  it('rejects non-syntax failures', () => {
    expect(isGeneratedFileSyntaxRepairable('provider_timeout')).toBe(false)
  })

  it('validateGeneratedFileSyntax fails on broken EntryForm', () => {
    const v = validateGeneratedFileSyntax('src/components/EntryForm.tsx', BROKEN_ENTRY_FORM)
    expect(v.ok).toBe(false)
    expect(v.errors.join(' ')).toMatch(/HTML\*Element|closing tag|JSX|parser/i)
  })

  it('validateGeneratedFileSyntax passes on fixed EntryForm', () => {
    const v = validateGeneratedFileSyntax('src/components/EntryForm.tsx', FIXED_ENTRY_FORM)
    expect(v.ok).toBe(true)
  })

  it('repair prompt includes original content and diagnostics', () => {
    const p = buildGeneratedFileSyntaxRepairPrompt({
      path: 'src/components/EntryForm.tsx',
      objective: 'Expense tracker',
      fullContent: BROKEN_ENTRY_FORM,
      errors: ["JSX element 'HTMLFormElement' has no corresponding closing tag"],
      repairReason: 'jsx_unclosed_tag',
    })
    expect(p).toContain('EntryForm.tsx')
    expect(p).toContain('HTMLFormElement')
    expect(p).toContain('generated_file_syntax_repair')
  })

  it('repair applies corrected file and passes validation', async () => {
    vi.mocked(completeChatForAgent).mockResolvedValue(FIXED_ENTRY_FORM)
    vi.mocked(applyGreenfieldBundleFile).mockResolvedValue({
      ok: true,
      patch: {
        id: 'p1',
        path: 'src/components/EntryForm.tsx',
        action: 'update',
        kind: 'full_file',
        summary: 'repair',
        content: FIXED_ENTRY_FORM,
        diffLines: [],
        reason: 'repair',
        uncertain: false,
      },
    })

    const logs: string[] = []
    const result = await repairGeneratedFileSyntax({
      path: 'src/components/EntryForm.tsx',
      fullContent: BROKEN_ENTRY_FORM,
      diagnostics: ["JSX element 'HTMLFormElement' has no corresponding closing tag"],
      objective: 'Build expense tracker',
      settings: { model: 'gemini' } as never,
      projectId: 'proj',
      sessionId: 'sess',
      allowDiskApply: true,
      useCloud: true,
      providerId: 'gemini',
      onLog: (l) => logs.push(l),
    })

    expect(result.ok).toBe(true)
    expect(applyGreenfieldBundleFile).toHaveBeenCalled()
    expect(logs.some((l) => l.includes('generatedFileSyntaxRepairStarted'))).toBe(true)
    expect(logs.some((l) => l.includes('repairReason=jsx_unclosed_tag'))).toBe(true)
    expect(logs.some((l) => l.includes('generatedFileSyntaxRepairApplied=true'))).toBe(true)
    expect(logs.some((l) => l.includes('generatedFileSyntaxRepairPassed=true'))).toBe(true)
  })

  it('fails after two repair attempts with generated_file_syntax_repair_failed', async () => {
    vi.mocked(completeChatForAgent).mockResolvedValue(BROKEN_ENTRY_FORM)
    vi.mocked(fetchRawFileContent).mockResolvedValue({
      kind: 'ok',
      raw: BROKEN_ENTRY_FORM,
      providerUsed: 'gemini',
      model: 'gemini',
      responseChars: 100,
      preview: '',
    })
    vi.mocked(applyGreenfieldBundleFile).mockResolvedValue({ ok: false, reason: 'still broken' })

    const result = await repairGeneratedFileSyntax({
      path: 'src/components/EntryForm.tsx',
      fullContent: BROKEN_ENTRY_FORM,
      diagnostics: ['JSX tags are not balanced.'],
      objective: 'Expense tracker',
      settings: {} as never,
      projectId: 'proj',
      sessionId: 'sess',
      allowDiskApply: true,
      maxAttempts: 2,
      useCloud: true,
      providerId: 'gemini',
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toContain(GENERATED_FILE_SYNTAX_REPAIR_FAILED)
    expect(result.attempts).toBe(2)
  })
})
