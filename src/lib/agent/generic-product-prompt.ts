import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import { productIntentDisplayName } from '@/lib/agent/product-intent'
import type { ProductIntent } from '@/lib/agent/product-intent'
import { buildAppEntryGenerationPromptLines } from '@/lib/agent/app-tsx-generation-rules'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

/** Broad UI direct-generation prompt for generic (non-calculator) products. */
export function buildGenericDirectFileUserPrompt(
  path: string,
  objective: string,
  productIntent: ProductIntent | string,
  opts?: {
    validationErrors?: string[]
    existingComponentPaths?: string[]
    objective?: string
    contractBlock?: string
  }
): string {
  const norm = normalizeRepoPath(path) || path
  const name = productIntentDisplayName(productIntent)
  const errors =
    opts?.validationErrors?.length ?
      `\nFix these validation errors:\n${opts.validationErrors.map((e) => `- ${e}`).join('\n')}`
    : ''

  if (isMainAppEntryPath(norm)) {
    return [
      `Return only the complete contents of ${norm}.`,
      'No JSON. No markdown. No code fences. No explanation.',
      ...buildAppEntryGenerationPromptLines({
        validationErrors: opts?.validationErrors,
        existingComponentPaths: opts?.existingComponentPaths,
        objective,
      }),
      `Implement a working ${name} UI described in the task.`,
      'Use real React state and event handlers — no placeholder scaffold text.',
      'Do NOT use calc-shell, calc-display, calc-grid, or calculator keypad markup.',
      'Remove default Vite starter content (no "Vite + React" demo-only page).',
      opts?.contractBlock ?? '',
      errors,
      `Task: ${objective}`,
    ]
      .filter(Boolean)
      .join('\n')
  }

  if (isStylesheetPath(norm)) {
    const mobile = /\bmobile[- ]?first\b/i.test(objective)
    return [
      `Return only the complete contents of ${norm}.`,
      'No JSON. No markdown. No code fences.',
      'Raw CSS only — never prefix output with the word "css".',
      `Style the ${name} app: layout, typography, cards, forms, buttons.`,
      mobile ? 'Mobile-first: use @media for small screens; touch-friendly tap targets.' : '',
      'Center content appropriately; use min-height: 100vh on html/body/#root when needed.',
      opts?.contractBlock ?? '',
      errors,
      `Task: ${objective}`,
    ]
      .filter(Boolean)
      .join('\n')
  }

  return [
    `Return only the complete file content for ${norm}.`,
    `Part of ${name} app. No JSON. No markdown.`,
    opts?.contractBlock ?? '',
    errors,
    `Task: ${objective}`,
  ].join('\n')
}

export function buildGenericShortDirectFileUserPrompt(
  path: string,
  productIntent: ProductIntent | string
): string {
  const norm = normalizeRepoPath(path) || path
  const name = productIntentDisplayName(productIntent)
  if (isMainAppEntryPath(norm)) {
    return `Write complete React TypeScript ${norm} for ${name}. Real UI, no Vite demo. Return code only.`
  }
  if (isStylesheetPath(norm)) {
    return `Write complete CSS for ${name}. Mobile-friendly layout. Return CSS only.`
  }
  return `Write complete ${norm} for ${name}. Return code only.`
}
