import type { SelectionRange } from '@/lib/ide/selection-range'
import { replaceLines, validateParses } from '@/lib/agent/ast/parser'
import { isAstCapablePath } from '@/lib/agent/ast/types'

export interface InlineApplyResult {
  ok: boolean
  content: string
  strategy: 'line_range' | 'direct'
  parseValid: boolean
  error?: string
}

/** AST-aware line-range replace with parse validation */
export async function computeInlineApply(
  filePath: string,
  fileContent: string,
  range: SelectionRange,
  replacement: string
): Promise<InlineApplyResult> {
  const trimmed = replacement.trimEnd()
  if (!trimmed && replacement.length === 0) {
    return { ok: false, content: fileContent, strategy: 'direct', parseValid: false, error: 'Empty replacement' }
  }

  if (isAstCapablePath(filePath)) {
    try {
      const content = replaceLines(
        fileContent,
        range.startLineNumber,
        range.endLineNumber,
        trimmed
      )
      if (!content) {
        return {
          ok: false,
          content: fileContent,
          strategy: 'line_range',
          parseValid: false,
          error: 'Invalid line range for replacement',
        }
      }
      const parseValid = await validateParses(filePath, content)
      if (parseValid) {
        return { ok: true, content, strategy: 'line_range', parseValid: true }
      }
      return {
        ok: false,
        content: fileContent,
        strategy: 'line_range',
        parseValid: false,
        error: 'Replacement failed TypeScript parse check — use Reject and try a smaller edit.',
      }
    } catch (e) {
      return {
        ok: false,
        content: fileContent,
        strategy: 'line_range',
        parseValid: false,
        error: e instanceof Error ? e.message : 'AST apply failed',
      }
    }
  }

  return { ok: true, content: fileContent, strategy: 'direct', parseValid: true }
}
