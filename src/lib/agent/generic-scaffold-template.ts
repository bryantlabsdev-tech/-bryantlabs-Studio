import type { ProjectTemplateId } from '@/lib/project-creator/types'

const SUPPORTED_GENERIC_TEMPLATES: ProjectTemplateId[] = [
  'react-vite',
  'react-vite-js',
  'nextjs',
]

/**
 * Pick project template from user prompt (generic scaffold only).
 * Defaults to Vite + React + TypeScript.
 */
export function inferGenericScaffoldTemplate(objective: string): ProjectTemplateId {
  const t = objective.toLowerCase()

  if (/\bnext\.?js\b/i.test(t) || /\bapp\s+router\b/i.test(t)) {
    return 'nextjs'
  }
  if (/\belectron\b/i.test(t) && /\breact\b/i.test(t)) {
    return 'electron'
  }
  if (
    /\bjavascript\b/i.test(t) &&
    !/\btypescript\b/i.test(t) &&
    !/\btsx\b/i.test(t)
  ) {
    return 'react-vite-js'
  }
  if (/\breact\s*\+\s*vite\b/i.test(t) && /\bjavascript\b/i.test(t)) {
    return 'react-vite-js'
  }

  return 'react-vite'
}

export function isGenericScaffoldTemplateSupported(
  template: ProjectTemplateId
): boolean {
  return SUPPORTED_GENERIC_TEMPLATES.includes(template)
}

export function resolveGenericScaffoldTemplate(objective: string): ProjectTemplateId {
  const inferred = inferGenericScaffoldTemplate(objective)
  if (isGenericScaffoldTemplateSupported(inferred)) return inferred
  return 'react-vite'
}

export function devCommandForTemplate(template: ProjectTemplateId): string {
  if (template === 'electron') return 'npm run electron:dev'
  if (template === 'nextjs') return 'npm run dev'
  return 'npm run dev'
}
