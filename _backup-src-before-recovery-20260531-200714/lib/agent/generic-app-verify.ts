/** Keywords from prompt for generic DOM/source verification. */
export function extractPromptKeywords(objective: string): string[] {
  const t = objective.toLowerCase()
  const keywords = new Set<string>()

  if (/gas|fuel|mpg|fill[- ]?up|tracker/i.test(t)) {
    ;['fuel', 'gas', 'mpg', 'fill', 'gallon', 'tracker', 'dashboard', 'history'].forEach(
      (k) => keywords.add(k)
    )
  }
  if (/habit/i.test(t)) keywords.add('habit')
  if (/todo|task/i.test(t)) keywords.add('todo')
  if (/note/i.test(t)) keywords.add('note')

  const words = t.match(/\b[a-z]{4,}\b/g) ?? []
  for (const w of words) {
    if (
      [
        'build',
        'create',
        'production',
        'ready',
        'mobile',
        'first',
        'scratch',
        'from',
        'with',
        'using',
        'tracker',
        'simple',
      ].includes(w)
    ) {
      continue
    }
    keywords.add(w)
  }

  return [...keywords].slice(0, 12)
}
