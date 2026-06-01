/** Dynamic product slug from prompt text — not a fixed catalog. */
export type ProductIntent = 'custom_app' | (string & {})

function slugifyPhrase(phrase: string): string {
  return phrase
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48)
}

/**
 * Infer a slug for logging/planning from the user prompt only.
 */
export function inferProductIntent(objective: string): ProductIntent | string {
  const t = objective.trim()
  if (!t) return 'custom_app'

  const buildApp = t.match(
    /\b(?:build|create|start|scaffold)\s+(?:a\s+)?(?:production[- ]ready\s+)?(?:mobile[- ]first\s+)?(.+?)\s+app\b/i
  )
  if (buildApp?.[1]) {
    const slug = slugifyPhrase(buildApp[1])
    if (slug && slug !== 'simple' && slug !== 'new') return slug
  }

  const named = t.match(/\b(?:build|create)\s+(?:a\s+)?([a-z][\w\s-]{2,40}?)(?:\s+from\s+scratch)?\b/i)
  if (named?.[1]) {
    const slug = slugifyPhrase(named[1])
    if (slug.length >= 3) return slug
  }

  return 'custom_app'
}

export function productIntentDisplayName(intent: ProductIntent | string): string {
  if (intent === 'custom_app') return 'App'
  return intent
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}
