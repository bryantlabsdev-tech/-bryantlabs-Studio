import { describe, expect, it } from 'vitest'
import {
  buildRunCreatedFullContentTemplate,
  buildRunCreatedFullContentRetryPrompt,
  enforceRunCreatedComponentEditForm,
  detectTsxGenericAngleBracketTrap,
  jsxTagsBalanced,
  validateRunCreatedFullContent,
} from '@/lib/agent/run-created-component-edit'
import { buildPatchWithFallbacks } from '@/lib/agent/surgical-patch-build'

const PATH = 'src/components/NumberButton.tsx'
const STUB = `export default function NumberButton() {
  return <button>Test Button</button>
}
`

const VALID_FULL = `export default function NumberButton() {
  return <button type="button">Click</button>
}
`

const MALFORMED =
  'export default function NumberButton() {\n' +
  '  return <button type="button">Test\n'

const TYPED =
  'type NumberButtonProps = { value: string; onClick: () => void }\n' +
  'export default function NumberButton({ value, onClick }: NumberButtonProps) {\n' +
  '  return <button type="button" onClick={onClick}>{value}</button>\n' +
  '}\n'

describe('enforceRunCreatedComponentEditForm', () => {
  it('rejects find/replace on run-created components', () => {
    const r = enforceRunCreatedComponentEditForm(
      { path: PATH, find: 'Test Button', replace: 'x', summary: 'edit' },
      PATH
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toMatch(/form B|fullContent/)
  })

  it('accepts fullContent-only form', () => {
    const r = enforceRunCreatedComponentEditForm(
      { path: PATH, fullContent: VALID_FULL, summary: 'implement' },
      PATH
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.fullContent).toContain('export default')
  })
})

describe('validateRunCreatedFullContent', () => {
  it('rejects malformed unclosed button JSX', () => {
    const r = validateRunCreatedFullContent(PATH, MALFORMED)
    expect(r.ok).toBe(false)
    expect(r.errors.some((e) => /JSX|closing tag|parse/i.test(e))).toBe(true)
  })

  it('accepts valid full component', () => {
    const r = validateRunCreatedFullContent(PATH, VALID_FULL)
    expect(r.ok).toBe(true)
    expect(r.content).toContain('export default function NumberButton')
  })

  it('jsxTagsBalanced catches unclosed tags', () => {
    expect(jsxTagsBalanced(MALFORMED).ok).toBe(false)
    expect(jsxTagsBalanced(VALID_FULL).ok).toBe(true)
  })

  it('detectTsxGenericAngleBracketTrap rejects Record<> in tsx', () => {
    const bad = `export default function X() {
  const m = {} as Record<string, number>
  return <div />
}`
    expect(detectTsxGenericAngleBracketTrap(bad)).toMatch(/Record/)
    expect(
      validateRunCreatedFullContent(PATH, bad).ok
    ).toBe(false)
  })
})

describe('retry prompt', () => {
  it('includes exact NumberButton template', () => {
    const prompt = buildRunCreatedFullContentRetryPrompt({
      path: PATH,
      errors: ['JSX element button has no corresponding closing tag'],
      retryCount: 1,
      strict: true,
    })
    expect(prompt).toContain('Return ONLY fullContent')
    expect(prompt).toContain(buildRunCreatedFullContentTemplate('NumberButton').trim())
  })
})

describe('integration: run-created patch path', () => {
  it('bad find/replace does not apply when fullContent path used separately', async () => {
    const result = await buildPatchWithFallbacks(
      {
        file: PATH,
        find: 'not in file',
        replace: TYPED,
        fullContent: TYPED,
      },
      STUB,
      {
        summary: 'test',
        runCreatedFiles: new Set([PATH]),
      }
    )
    expect(result.strategy).toBe('new_file_full_replace')
    expect(result.patch?.content).toContain('NumberButtonProps')
  })
})
