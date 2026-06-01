import { describe, expect, it } from 'vitest'
import {
  buildPatchWithFallbacks,
  formatPatchBuildFailureForModel,
} from '@/lib/agent/surgical-patch-build'
import { prepareCssContentForApply } from '@/lib/agent/full-regeneration/css-repair'
import { applyTolerantFindReplace } from '@/lib/agent/ast/find-replace-tolerant'
import {
  isRunCreatedPlaceholderContent,
  registerRunCreatedPath,
  synthesizeFullContentForRunCreated,
} from '@/lib/agent/run-created-files'

const NUMBER_BUTTON_STUB = `export default function NumberButton() {
  return <button>Test Button</button>
}
`

const NUMBER_BUTTON_TYPED = `type NumberButtonProps = {
  value: string
  onClick: () => void
}

export default function NumberButton({ value, onClick }: NumberButtonProps) {
  return (
    <button type="button" onClick={onClick}>
      {value}
    </button>
  )
}
`

describe('run-created helpers', () => {
  it('detects NumberButton stub as placeholder', () => {
    expect(isRunCreatedPlaceholderContent(NUMBER_BUTTON_STUB)).toBe(true)
  })

  it('synthesizes full component from typed replace', () => {
    const synthesized = synthesizeFullContentForRunCreated(
      NUMBER_BUTTON_STUB,
      NUMBER_BUTTON_TYPED,
      'src/components/NumberButton.tsx'
    )
    expect(synthesized).toContain('NumberButtonProps')
  })

  it('registerRunCreatedPath marks placeholder stub files', () => {
    const set = new Set<string>()
    const marked = registerRunCreatedPath('src/components/NumberButton.tsx', {
      runCreatedFiles: set,
      beforeContent: NUMBER_BUTTON_STUB,
    })
    expect(marked).toBe(true)
    expect(set.has('src/components/NumberButton.tsx')).toBe(true)
  })
})

describe('applyTolerantFindReplace', () => {
  it('matches stub NumberButton with flexible whitespace find', () => {
    const find = `export default function NumberButton() {
  return <button>Test Button</button>
}`
    const result = applyTolerantFindReplace(NUMBER_BUTTON_STUB, find, NUMBER_BUTTON_TYPED, {
      allowSmallerSnippet: true,
    })
    expect(result.ok).toBe(true)
    expect(result.content).toContain('NumberButtonProps')
    expect(result.content).not.toContain('Test Button')
  })
})

describe('buildPatchWithFallbacks', () => {
  const runCreatedOpts = {
    summary: 'Implement NumberButton',
    runCreatedFiles: new Set(['src/components/NumberButton.tsx']),
    runCreatedFilePaths: ['src/components/NumberButton.tsx'],
  }

  it('builds patch via surgical_replace for exact find', async () => {
    const result = await buildPatchWithFallbacks(
      {
        file: 'src/components/NumberButton.tsx',
        find: 'Test Button',
        replace: '{value}',
      },
      NUMBER_BUTTON_STUB,
      { ...runCreatedOpts, summary: 'Wire button label' }
    )
    expect(result.patch).not.toBeNull()
    expect(result.strategy).toBe('surgical_replace')
    expect(result.fallbackUsed).toBe('surgical_replace')
  })

  it('bad find on run-created stub uses new_file_full_replace', async () => {
    const result = await buildPatchWithFallbacks(
      {
        file: 'src/components/NumberButton.tsx',
        find: 'this find string does not exist in file',
        replace: NUMBER_BUTTON_TYPED,
      },
      NUMBER_BUTTON_STUB,
      runCreatedOpts
    )
    expect(result.patch).not.toBeNull()
    expect(result.strategy).toBe('new_file_full_replace')
    expect(result.fallbackUsed).toBe('new_file_full_replace')
    expect(result.isRunCreatedFile).toBe(true)
    expect(result.patch!.content).toContain('NumberButtonProps')
    expect(result.patch!.content).not.toContain('Test Button')
    expect(result.failure).toBeUndefined()
  })

  it('run-created index.css uses css_full_content, not React new_file_full_replace', async () => {
    const before = 'body { margin: 0; }'
    const full = `body {
  margin: 0;
  padding: 0;
  font-family: system-ui, sans-serif;
}
`
    const result = await buildPatchWithFallbacks(
      {
        file: 'src/index.css',
        find: 'nonexistent snippet',
        replace: 'ignored',
        fullContent: full,
      },
      before,
      {
        summary: 'Fix stylesheet',
        runCreatedFiles: new Set(['src/index.css']),
        runCreatedFilePaths: ['src/index.css'],
      }
    )
    expect(result.patch).not.toBeNull()
    expect(result.strategy).toBe('css_full_content')
    expect(result.fallbackUsed).toBe('css_full_content')
    expect(result.patch!.content).toContain('font-family')
    const strategies = result.failure?.strategiesAttempted ?? result.strategy ? [result.strategy!] : []
    expect(strategies).not.toContain('new_file_full_replace')
  })

  it('repairs invalid failure JSON CSS via fullContent fallback', async () => {
    const before = 'body { margin: 0; }'
    const invalid = `"failure": true,
body { margin: 0; }`
    const prep = prepareCssContentForApply(invalid)
    expect(prep.ok).toBe(true)

    const result = await buildPatchWithFallbacks(
      {
        file: 'src/index.css',
        find: 'does not match',
        replace: 'x',
        fullContent: invalid,
      },
      before,
      { summary: 'Repair CSS' }
    )
    expect(result.patch).not.toBeNull()
    expect(result.strategy).toBe('css_full_content')
    expect(result.patch!.content).not.toContain('"failure"')
  })

  it('CSS failure message never mentions full component text', () => {
    const failure = {
      path: 'src/index.css',
      strategiesAttempted: ['surgical_replace' as const],
      find: 'body',
      replace: '',
      fullContent: '',
      beforeContent: 'body { margin: 0; }',
      lastError: 'CSS edit failed',
      isRunCreatedFile: true,
      hasFullContent: false,
      fallbackUsed: 'none' as const,
    }
    const msg = formatPatchBuildFailureForModel(failure)
    expect(msg).toContain('Provide valid CSS fullContent or find+replace')
    expect(msg).not.toMatch(/full component text/i)
  })

  it('run-created .ts utility uses new_file_full_replace when only fullContent', async () => {
    const content =
      'export const STORAGE_KEY = "expenses"\nexport function loadEntries() { return [] }\n'
    const result = await buildPatchWithFallbacks(
      {
        file: 'src/lib/storage.ts',
        fullContent: content,
        allowFullRewrite: true,
      },
      '',
      {
        summary: 'Storage helpers',
        runCreatedFiles: new Set(['src/lib/storage.ts']),
        runCreatedFilePaths: ['src/lib/storage.ts'],
      }
    )
    expect(result.patch).not.toBeNull()
    expect(result.strategy).toBe('new_file_full_replace')
    expect(result.patch!.content).toContain('STORAGE_KEY')
  })

  it('does not full-replace existing files when find fails', async () => {
    const result = await buildPatchWithFallbacks(
      {
        file: 'src/components/NumberButton.tsx',
        find: 'this text is not in the file at all',
        replace: NUMBER_BUTTON_TYPED,
      },
      NUMBER_BUTTON_STUB,
      { summary: 'Should not apply full replace' }
    )
    expect(result.patch).toBeNull()
    expect(result.failure?.strategiesAttempted).not.toContain('new_file_full_replace')
    expect(result.isRunCreatedFile).toBe(false)
  })
})
