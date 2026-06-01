import { parseTsxOfficial } from '@/lib/agent/tsx-official-parse'
import { normalizeTsxLineEndings } from '@/lib/agent/full-regeneration/sanitize'

function escapeJsString(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").slice(0, 80)
}

function deriveTitle(objective: string): string {
  const quoted = objective.match(/["']([^"']{3,60})["']/)
  if (quoted?.[1]) return quoted[1].trim()

  const build = objective.match(
    /\b(?:build|create|make)\s+(?:a\s+)?(?:simple\s+)?(.{3,50}?)(?:\s+app|\s+with|\s+that|$)/i
  )
  if (build?.[1]) {
    return build[1]
      .replace(/\b(?:app|ui|component)\b/gi, '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 60)
  }

  const words = objective
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(the|and|with|for|this|that|into|from)$/i.test(w))
    .slice(0, 5)
  if (words.length) {
    return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')
  }
  return 'App'
}

/** Neutral feature labels from prompt — not app-specific behavior. */
function deriveFeatureLabels(objective: string): string[] {
  const labels = new Set<string>()
  const tokens = objective.match(/\b[a-z][a-z0-9]{2,}\b/gi) ?? []
  const stop = new Set([
    'the',
    'and',
    'with',
    'for',
    'this',
    'that',
    'into',
    'from',
    'build',
    'create',
    'make',
    'simple',
    'react',
    'app',
    'file',
    'turn',
    'real',
  ])

  for (const t of tokens) {
    const lower = t.toLowerCase()
    if (stop.has(lower) || lower.length < 4) continue
    if (/^(submit|save|delete|add|remove|search|filter|export|import)$/i.test(t)) {
      labels.add(t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())
    }
  }

  const buttonHints = objective.match(/\b(?:button|btn)s?\s+(?:for|to|labeled?)?\s*([^.!?]{3,40})/i)
  if (buttonHints?.[1]) {
    for (const part of buttonHints[1].split(/,|\band\b/)) {
      const cleaned = part.trim().replace(/^["']|["']$/g, '')
      if (cleaned.length >= 3 && cleaned.length <= 32) labels.add(cleaned)
    }
  }

  return [...labels].slice(0, 6)
}

/**
 * Safe structural React scaffold — placeholders only, no domain logic.
 */
export function buildGenericReactScaffold(opts: {
  path: string
  objective: string
}): string {
  const title = deriveTitle(opts.objective)
  const features = deriveFeatureLabels(opts.objective)
  const sections =
    features.length > 0
      ? features.map((f) => `        <section className="scaffold-section">\n          <h2>${escapeJsString(f)}</h2>\n          <p className="scaffold-placeholder">Placeholder — wire up from your prompt.</p>\n        </section>`)
      : [
          '        <section className="scaffold-section">\n          <h2>Main</h2>\n          <p className="scaffold-placeholder">Placeholder — implement your UI here.</p>\n        </section>',
        ]

  const buttons = features
    .filter((f) => /button|submit|save|add|remove|search|filter/i.test(f))
    .slice(0, 4)
  const buttonBlock =
    buttons.length > 0
      ? `      <div className="scaffold-actions">\n${buttons.map((b) => `        <button type="button" className="scaffold-btn">${escapeJsString(b)}</button>`).join('\n')}\n      </div>\n`
      : ''

  return normalizeTsxLineEndings(`import { useState } from 'react'

export default function App() {
  const [status] = useState('Ready')

  return (
    <div className="app-scaffold">
      <header className="scaffold-header">
        <h1>${escapeJsString(title)}</h1>
        <p className="scaffold-subtitle">Safe scaffold — replace with your implementation.</p>
      </header>
      <main className="scaffold-main">
${sections.join('\n')}
      </main>
${buttonBlock}      <div className="scaffold-state" role="status" aria-live="polite">
        <span className="scaffold-state-label">State</span>
        <output>{status}</output>
      </div>
    </div>
  )
}
`)
}

export function buildGenericCssScaffold(objective: string): string {
  const title = deriveTitle(objective)
  return `:root {
  font-family: system-ui, sans-serif;
}

.app-scaffold {
  max-width: 42rem;
  margin: 2rem auto;
  padding: 1.5rem;
}

.scaffold-header h1 {
  margin: 0 0 0.5rem;
}

.scaffold-subtitle {
  opacity: 0.75;
  margin: 0;
}

.scaffold-section {
  margin: 1rem 0;
  padding: 1rem;
  border: 1px solid #ccc;
  border-radius: 8px;
}

.scaffold-actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin: 1rem 0;
}

.scaffold-btn {
  padding: 0.5rem 1rem;
  cursor: pointer;
}

.scaffold-state {
  margin-top: 1rem;
  padding: 0.75rem;
  background: #f4f4f5;
  border-radius: 6px;
}

/* ${title} — generic scaffold */
`
}

export function assertGenericScaffoldValid(path: string, content: string): boolean {
  return parseTsxOfficial(path, content).ok
}
