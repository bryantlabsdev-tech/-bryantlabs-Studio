import { describe, expect, it } from 'vitest'
import { countTopLevelRootBlocks } from '@/lib/agent/full-regeneration/css-rule-blocks'
import {
  mergeDuplicateCssRuleBlocks,
  prepareCssContentForApply,
  repairCssSyntax,
} from '@/lib/agent/full-regeneration/css-repair'
import {
  detectJsonLeakInCss,
  validateCssContentDetailed,
} from '@/lib/agent/full-regeneration/css-validate'

const VALID = `:root {
  --accent: #6366f1;
}

.app {
  padding: 1rem;
}
`

describe('detectJsonLeakInCss', () => {
  it('flags escaped failure JSON token', () => {
    const bad = `.app {
  "failure": true,
  color: red;
}`
    const issues = detectJsonLeakInCss(bad)
    expect(issues.some((i) => i.code === 'json_in_css' && i.token === 'failure')).toBe(true)
    expect(issues[0]?.snippet).toContain('failure')
  })

  it('flags \\"failure\\" quoted token line', () => {
    const bad = `.card {
  \\"failure\\"
  padding: 1rem;
}`
    const issues = detectJsonLeakInCss(bad)
    expect(issues.length).toBeGreaterThan(0)
  })
})

describe('repairCssSyntax', () => {
  it('removes JSON leak and validates', () => {
    const bad = `${VALID}
.broken {
  "failure": true,
  color: blue;
}
`
    const repaired = repairCssSyntax(bad)
    expect(
      repaired.steps.some(
        (s) => s.startsWith('remove_invalid') || s.startsWith('strip_inline_json')
      )
    ).toBe(true)
    const after = validateCssContentDetailed(repaired.content)
    expect(after.ok).toBe(true)
    expect(repaired.content).not.toMatch(/"failure"/)
  })
})

describe('top-level CSS duplicate detection', () => {
  it('allows :root inside @media after top-level merge', () => {
    const input = `:root { --a: 1; }
@media (max-width: 600px) {
  :root { --a: 2; }
}
:root { --b: 3; }
body { margin: 0; }
`
    const result = prepareCssContentForApply(input)
    expect(result.ok).toBe(true)
    expect(result.repaired).toBe(true)
    expect(countTopLevelRootBlocks(result.content)).toBe(1)
  })
})

describe('mergeDuplicateCssRuleBlocks', () => {
  it('merges duplicate :root and body blocks', () => {
    const input = `:root {
  --a: 1;
}
* { box-sizing: border-box; }
:root {
  --b: 2;
}
body {
  margin: 0;
}
html {
  height: 100%;
}
body {
  padding: 0;
}
.app { color: red; }
`
    const merged = mergeDuplicateCssRuleBlocks(input)
    expect(merged.steps).toContain('merge_duplicate_:root')
    expect(merged.steps).toContain('merge_duplicate_body')
    const v = validateCssContentDetailed(merged.content)
    expect(v.ok).toBe(true)
    expect((merged.content.match(/:root\s*\{/gi) ?? []).length).toBe(1)
  })
})

describe('prepareCssContentForApply', () => {
  it('repairs invalid CSS before apply', () => {
    const input = `.x { "failure": true, color: red; }`
    const result = prepareCssContentForApply(input)
    expect(result.repaired).toBe(true)
    expect(result.ok).toBe(true)
    expect(result.content).toContain('.x')
    expect(result.content).not.toContain('"failure"')
  })

  it('passes through valid CSS unchanged', () => {
    const result = prepareCssContentForApply(VALID)
    expect(result.ok).toBe(true)
    expect(result.repaired).toBe(false)
  })

  it('repairs duplicate :root from model output', () => {
    const input = `\`\`\`css
:root { --primary: #333; }
:root { --secondary: #666; }
body { margin: 0; }
body { padding: 0; }
html { height: 100%; }
\`\`\``
    const result = prepareCssContentForApply(input)
    expect(result.ok).toBe(true)
    expect(result.repaired).toBe(true)
    expect((result.content.match(/:root\s*\{/gi) ?? []).length).toBe(1)
  })
})
