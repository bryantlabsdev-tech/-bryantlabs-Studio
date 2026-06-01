import {
  buildGenericProductBlueprint,
  formatBlueprintPlanningLines,
} from '@/lib/agent/generic-product-blueprint'
import { productIntentDisplayName } from '@/lib/agent/product-intent'
import type { ProductIntent } from '@/lib/agent/product-intent'

const FORBIDDEN_PLANNING = [
  'Do NOT plan calculator-specific classes (calc-shell, calc-display, calc-grid, calc-btn).',
  'Do NOT plan counter-specific templates unless the user asked for a counter.',
  'Do NOT invent NumberButton.tsx, OperatorButton.tsx, ResultDisplay.tsx, or ButtonContainer.tsx.',
  'Plan ONLY files and components that match the user product request.',
].join('\n')

/** Planning note injected for generic scaffold mode (unknown app types). */
export function buildGenericProductPlanPromptBlock(
  objective: string,
  productIntent: ProductIntent | string,
  opts?: { existingPaths?: Set<string> }
): string {
  const blueprint = buildGenericProductBlueprint(objective, {
    existingPaths: opts?.existingPaths,
  })
  const name = productIntentDisplayName(productIntent)
  const wantsMobile =
    /\bmobile[- ]?first\b/i.test(objective) || /\bresponsive\b/i.test(objective)
  const wantsProduction = /\bproduction[- ]ready\b/i.test(objective)

  const lines = [
    'GENERIC APP BUILDER MODE (Cursor-style scaffolding):',
    `- Product: ${name} (productIntent=${productIntent})`,
    `- User request: ${objective.trim().slice(0, 500)}`,
    FORBIDDEN_PLANNING,
    formatBlueprintPlanningLines(blueprint),
    '- Run npx tsc --noEmit and npm run build after edits.',
  ]

  if (wantsMobile) {
    lines.push('- Include mobile-first responsive CSS (@media, touch-friendly controls).')
  }
  if (wantsProduction) {
    lines.push('- Production-ready: real state, persistence where appropriate, no TODO placeholders.')
  }

  return lines.join('\n')
}
