import { parseTsxOfficial } from '@/lib/agent/tsx-official-parse'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { validateCssContent } from '@/lib/agent/full-regeneration/css-validate'
import { resolveRegenerationTarget } from '@/lib/agent/full-regeneration/target'
import type { FullRegenValidationResult } from '@/lib/agent/full-regeneration/types'

export function validateFullRegenTsx(path: string, content: string): FullRegenValidationResult {
  if (resolveRegenerationTarget(path) === 'css') {
    return validateCssContent(content)
  }

  if (!isReactFile(path)) {
    return {
      ok: true,
      official: {
        ok: true,
        parser: 'typescript',
        diagnostics: [],
        summary: 'Non-TSX path — skipped official parse',
      },
    }
  }

  const official = parseTsxOfficial(path, content)
  return { ok: official.ok, official }
}

export function formatOfficialDiagnostics(result: FullRegenValidationResult): string {
  if (result.ok) return 'TSX parse: passed'
  return result.official.diagnostics
    .map((d) => `${d.line}:${d.column} ${d.message}`)
    .join('; ')
}
