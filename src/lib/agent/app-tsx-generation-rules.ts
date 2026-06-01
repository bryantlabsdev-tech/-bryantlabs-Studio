/** JSX tag names models often misuse as components instead of imports. */
export const FORBIDDEN_APP_JSX_TAG_NAMES = ['Expense', 'Category', 'Tracker'] as const

const FORBIDDEN_TAG_RE = /\b(Expense|Category|Tracker)\b/

export function buildAppEntryGenerationPromptLines(opts?: {
  validationErrors?: string[]
  existingComponentPaths?: string[]
  objective?: string
}): string[] {
  const lines = [
    'Use export default function App() — complete file, not JSX-only.',
    'Do NOT use JSX tags named Expense, Category, or Tracker.',
    'Do not write <Expense>, <Category>, or <Tracker> (or self-closing variants).',
    'Import only modules that exist in this project; use imported PascalCase names in JSX.',
    'Use lowercase HTML elements (div, section, button, form, etc.) for layout wrappers.',
    'Wire existing src/components/* and src/lib/* modules — do not invent new top-level tags.',
  ]

  lines.push(
    'Do not use angle-bracket generics in this .tsx file (no useState<T>, no FC<T>).',
    'Prefer type assertions (e.g. useState([] as Item[])) or move types to a separate .ts module.',
    'Never name types the same as likely JSX tags (Expense, Category, Tracker, Todo, Game, etc.).'
  )

  const components = opts?.existingComponentPaths?.filter((p) =>
    /\/components\//i.test(p)
  )
  if (components?.length) {
    lines.push(
      `Existing components on disk (import these): ${components.join(', ')}`
    )
  }

  if (opts?.validationErrors?.length) {
    lines.push(
      `Fix these errors:\n${opts.validationErrors.map((e) => `- ${e}`).join('\n')}`
    )
  }

  return lines
}

/** Detect forbidden or likely-unimported custom JSX tags in App.tsx. */
export function detectForbiddenAppJsxTags(content: string): string[] {
  const errors: string[] = []
  const importNames = new Set<string>()
  for (const m of content.matchAll(
    /import\s+(?:type\s+)?(?:\{([^}]+)\}|(\w+))\s+from\s+['"][^'"]+['"]/g
  )) {
    const named = m[1]
    if (named) {
      for (const part of named.split(',')) {
        const name = part
          .trim()
          .split(/\s+as\s+/i)[0]
          ?.trim()
        if (name && /^[A-Z]/.test(name)) importNames.add(name)
      }
    }
    const defaultName = m[2]
    if (defaultName && /^[A-Z]/.test(defaultName)) importNames.add(defaultName)
  }

  for (const tag of FORBIDDEN_APP_JSX_TAG_NAMES) {
    const openRe = new RegExp(`<${tag}(?:\\s|>|/)`, 'g')
    if (openRe.test(content)) {
      errors.push(
        `Forbidden JSX tag <${tag}> — import an existing component and use that name, or use HTML elements.`
      )
    }
  }

  for (const m of content.matchAll(/<([A-Z][a-zA-Z0-9]*)\b/g)) {
    const name = m[1]
    if (!name || FORBIDDEN_TAG_RE.test(name)) continue
    if (['React', 'Fragment'].includes(name)) continue
    if (!importNames.has(name)) {
      errors.push(
        `JSX uses <${name}> but it is not imported — import from an existing file or use HTML elements.`
      )
    }
  }

  return [...new Set(errors)]
}
