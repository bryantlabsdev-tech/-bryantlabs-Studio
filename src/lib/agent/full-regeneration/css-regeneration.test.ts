import { describe, expect, it } from 'vitest'
import type { AppSettings } from '@/types'
import {
  CHUNKED_CSS_REGENERATION_MESSAGE,
  estimateCssRegenerationBudget,
  resolveCssRegenerationStrategy,
} from '@/lib/agent/full-regeneration/css-regeneration-policy'
import { mergeCssSections, runCssRegenerationPipeline } from '@/lib/agent/full-regeneration/css-regeneration'
import { sanitizeAndExtractCss, stripCssFenceLines } from '@/lib/agent/full-regeneration/css-sanitize'
import { validateCssContent } from '@/lib/agent/full-regeneration/css-validate'
import { runFullRegenerationPipeline } from '@/lib/agent/full-regeneration/pipeline'

const CSS_PATH = 'src/index.css'
const fakeSettings = {
  ollamaBaseUrl: 'http://localhost:11434',
  model: 'qwen2.5-coder:3b',
  aiProvider: 'ollama',
} as AppSettings

const VALID_CSS = `:root {
  --accent: #6366f1;
  font-family: system-ui, sans-serif;
}

.app {
  max-width: 48rem;
  margin: 0 auto;
  padding: 1.5rem;
}

.card {
  border-radius: 12px;
  padding: 1rem;
  background: #fff;
}

@media (max-width: 640px) {
  .app {
    padding: 1rem;
  }
}
`

describe('css-regeneration-policy', () => {
  it('chooses chunked mode for large stylesheets', () => {
    const budget = estimateCssRegenerationBudget(VALID_CSS.repeat(40), 'polish dashboard UI')
    const strategy = resolveCssRegenerationStrategy({
      budget,
      model: 'llama3.1:8b',
      settings: fakeSettings,
    })
    expect(strategy.mode).toBe('chunked')
    expect(strategy.statusMessage).toBe(CHUNKED_CSS_REGENERATION_MESSAGE)
  })

  it('prefers surgical patches for weak model on very large CSS', () => {
    const budget = estimateCssRegenerationBudget('x'.repeat(6000), 'full redesign')
    const strategy = resolveCssRegenerationStrategy({
      budget,
      model: 'qwen2.5-coder:3b',
      settings: fakeSettings,
    })
    expect(strategy.mode).toBe('surgical_preferred')
  })
})

describe('css-sanitize', () => {
  it('parses double-fenced Groq-style CSS output', () => {
    const raw = '```css\n```css\n:root { --x: 1; }\n.app { color: red; }\n```'
    const stripped = stripCssFenceLines(raw)
    const { content } = sanitizeAndExtractCss(stripped)
    expect(content).toContain(':root')
    expect(content).toContain('.app')
    expect(content).not.toContain('```')
  })
})

describe('css-validate', () => {
  it('rejects JSON failure token in stylesheet', () => {
    const result = validateCssContent(`.app {
  "failure": true,
}`)
    expect(result.ok).toBe(false)
    expect(result.official.summary).toMatch(/failure|JSON/i)
  })

  it('rejects unmatched braces', () => {
    const result = validateCssContent('.broken { color: red;')
    expect(result.ok).toBe(false)
    expect(result.official.diagnostics.some((d) => /brace/i.test(d.message))).toBe(true)
  })

  it('rejects duplicate :root blocks', () => {
    const result = validateCssContent(':root { a: 1; } :root { b: 2; }')
    expect(result.ok).toBe(false)
  })
})

describe('css-regeneration pipeline', () => {
  it('generates CSS from JSON fullContent (full mode)', async () => {
    const raw = JSON.stringify({
      path: CSS_PATH,
      fullContent: VALID_CSS,
      summary: 'polish ui',
    })
    const result = await runCssRegenerationPipeline({
      path: CSS_PATH,
      objective: 'polish the dashboard UI',
      before: 'body { margin: 0; }',
      settings: { ...fakeSettings, model: 'qwen2.5-coder:14b' },
      rawModelOutput: raw,
    })
    expect(result.ok).toBe(true)
    expect(result.fullContent).toContain('.card')
    expect(result.validation?.ok).toBe(true)
  })

  it('routes index.css through CSS pipeline in runFullRegenerationPipeline', async () => {
    const raw = JSON.stringify({
      path: CSS_PATH,
      fullContent: VALID_CSS,
      summary: 'styles',
    })
    const result = await runFullRegenerationPipeline({
      path: CSS_PATH,
      objective: 'upgrade UI styles',
      before: 'body { margin: 0; }',
      settings: { ...fakeSettings, model: 'qwen2.5-coder:14b' },
      rawModelOutput: raw,
    })
    expect(result.ok).toBe(true)
    expect(result.fullContent).toContain('.card')
  })

  it('uses chunked CSS regeneration for weak local models', async () => {
    const sectionCss: Record<string, string> = {
      'root/theme': ':root { --brand: #22c55e; }',
      layout: '.app { display: grid; gap: 1rem; }',
      cards: '.card { border: 1px solid #ddd; }',
      buttons: '.btn { padding: 0.5rem 1rem; }',
      animations: '@keyframes fade { from { opacity: 0; } to { opacity: 1; } }',
      responsive: '@media (max-width: 768px) { .app { padding: 1rem; } }',
    }
    const result = await runCssRegenerationPipeline({
      path: CSS_PATH,
      objective: 'modernize the app UI',
      before: '@tailwind base;\nbody { margin: 0; }\n',
      settings: fakeSettings,
      forceChunkedCss: true,
      cssSectionChat: async (label) => {
        return JSON.stringify({
          fullContent: sectionCss[label] ?? `.section { }`,
        })
      },
    })
    expect(result.ok).toBe(true)
    expect(result.summary).toContain(CHUNKED_CSS_REGENERATION_MESSAGE)
    expect(result.fullContent).toContain('@tailwind base')
    expect(result.fullContent).toContain('.card')
    expect(mergeCssSections('', [{ comment: 'test', content: '.x { color: red; }' }])).toContain('.x')
  })

  it('no longer fails immediately without model output for CSS', async () => {
    const result = await runFullRegenerationPipeline({
      path: CSS_PATH,
      objective: 'rebuild styles',
      before: VALID_CSS,
      settings: undefined,
    })
    expect(result.failureMessage).toBe('Could not generate file content')
    expect(result.ok).toBe(false)
  })
})
