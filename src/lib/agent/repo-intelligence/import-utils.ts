/** Deduplicate and sort leading import lines. */
export function dedupeAndSortImports(content: string): {
  content: string
  changed: boolean
} {
  const lines = content.split('\n')
  let i = 0
  const head: string[] = []
  while (i < lines.length) {
    const line = lines[i]
    if (/^\s*import\s+/.test(line)) {
      head.push(line)
      i++
      continue
    }
    if (line.trim() === '' && head.length > 0) {
      i++
      continue
    }
    break
  }

  if (head.length < 2) return { content, changed: false }

  const seen = new Set<string>()
  const deduped: string[] = []
  for (const line of head) {
    const spec = line.match(/from\s+['"]([^'"]+)['"]/)?.[1] ?? line.trim()
    if (seen.has(spec)) continue
    seen.add(spec)
    deduped.push(line)
  }
  deduped.sort((a, b) => a.localeCompare(b))

  const tail = lines.slice(i)
  const out = [...deduped, ...tail].join('\n')
  return { content: out, changed: out !== content }
}

/** Block duplicate `import React` default + namespace patterns */
export function stripDuplicateReactImports(content: string): string {
  let seenReact = false
  const lines = content.split('\n')
  const kept: string[] = []
  for (const line of lines) {
    if (/^\s*import\s+React\b/.test(line) || /^\s*import\s+\*\s+as\s+React\b/.test(line)) {
      if (seenReact) continue
      seenReact = true
    }
    kept.push(line)
  }
  return kept.join('\n')
}

export function normalizeImportsPostEdit(content: string): string {
  let c = stripDuplicateReactImports(content)
  const d = dedupeAndSortImports(c)
  return d.changed ? d.content : c
}
