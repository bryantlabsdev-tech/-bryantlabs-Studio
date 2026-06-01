import type { AstTargetKind } from '@/types/agent'
import {
  findAstTargets,
  replaceSpan,
  replaceLines,
  validateParses,
} from '@/lib/agent/ast/parser'
import { tryImportPatch } from '@/lib/agent/ast/import-edit'
import type { SurgicalPatchInput, SurgicalPatchResult } from '@/lib/agent/ast/types'
import { isAstCapablePath } from '@/lib/agent/ast/types'
import { applyTolerantFindReplace } from '@/lib/agent/ast/find-replace-tolerant'

function countChangedLines(before: string, after: string): number {
  const b = before.split('\n')
  const a = after.split('\n')
  const max = Math.max(b.length, a.length)
  let n = 0
  for (let i = 0; i < max; i++) {
    if ((b[i] ?? '') !== (a[i] ?? '')) n++
  }
  return n
}

function minimalEditScore(
  linesChanged: number,
  linesTotal: number,
  strategy: SurgicalPatchResult['strategy'],
  nodesTouched: number
): number {
  const ratio = linesTotal > 0 ? linesChanged / linesTotal : 1
  let score = 100 - Math.round(ratio * 80) - nodesTouched * 2

  switch (strategy) {
    case 'ast':
      score += 12
      break
    case 'find_replace':
      score += 6
      break
    case 'line_range':
      score += 4
      break
    case 'append':
    case 'prepend':
      score += 2
      break
    case 'full_file':
      score -= 40
      break
  }

  return Math.max(0, Math.min(100, score))
}

function applyFindReplace(
  filePath: string,
  source: string,
  find: string,
  replace: string
): { ok: boolean; content: string; error?: string } {
  if (isAstCapablePath(filePath)) {
    const partialInlineStyle = isPartialInlineStyleObjectEdit(source, find, replace)
    if (partialInlineStyle) {
      return {
        ok: false,
        content: source,
        error:
          'find/replace split a JSX inline style object (style={{...}}). Use className + index.css or full regeneration.',
      }
    }
  }
  const tolerant = applyTolerantFindReplace(source, find, replace, {
    allowSmallerSnippet: true,
  })
  if (tolerant.ok) {
    const matched = tolerant.matchedFind ?? find
    const count = source.split(matched).length - 1
    return {
      ok: true,
      content: normalizeJsxPatchContent(filePath, tolerant.content),
      error:
        tolerant.attempt && tolerant.attempt !== 'exact'
          ? `matched via ${tolerant.attempt}${count > 1 ? ` (first of ${count})` : ''}`
          : count > 1
            ? `replaced first of ${count} matches`
            : undefined,
    }
  }

  return { ok: false, content: source, error: tolerant.error ?? 'find string not found' }
}

function normalizeJsxPatchContent(filePath: string, content: string): string {
  if (!isAstCapablePath(filePath)) return content
  let next = content.replace(/\r\n/g, '\n')
  if (!next.endsWith('\n')) next += '\n'
  return next
}

function looksLikePartialStyleChunk(text: string): boolean {
  const hasStyleOpen = /style\s*=\s*\{\{/.test(text)
  const hasStyleClose = /\}\}/.test(text)
  return hasStyleOpen !== hasStyleClose
}

function isPartialInlineStyleObjectEdit(
  source: string,
  find: string,
  replace: string
): boolean {
  if (!/style\s*=\s*\{\{/.test(source)) return false
  if (!find.trim() || !replace.trim()) return false
  if (!/style\s*=\s*\{\{|\}\}/.test(find + replace)) return false
  if (looksLikePartialStyleChunk(find)) return true
  if (looksLikePartialStyleChunk(replace)) return true
  return false
}

async function tryAstNodeReplace(
  filePath: string,
  source: string,
  targetKind: AstTargetKind,
  targetSymbol: string,
  replace: string
): Promise<SurgicalPatchResult | null> {
  const targets = await findAstTargets(filePath, source, targetKind, targetSymbol)
  if (!targets.length) return null

  const target = targets[0]
  const content = replaceSpan(source, target.span, replace)
  const parseValid = await validateParses(filePath, content)
  if (!parseValid) return null

  const linesTotal = source.split('\n').length
  const linesChanged = countChangedLines(source, content)

  return {
    ok: true,
    content,
    strategy: 'ast',
    target,
    linesChanged,
    linesTotal,
    minimalEditScore: minimalEditScore(linesChanged, linesTotal, 'ast', 1),
    nodesTouched: 1,
    parseValid: true,
    requiresConfirmation: false,
  }
}

/**
 * Apply patch strategies in priority order (surgical first).
 */
export async function applySurgicalPatch(
  input: SurgicalPatchInput
): Promise<SurgicalPatchResult> {
  const {
    filePath,
    source,
    targetKind = 'unknown',
    targetSymbol,
    find,
    replace = '',
    lineStart,
    lineEnd,
    append,
    prepend,
    fullContent,
    allowFullRewrite = false,
  } = input

  const linesTotal = source.split('\n').length
  const astCapable = isAstCapablePath(filePath)

  // 1. AST node replacement
  if (astCapable && targetSymbol && replace && targetKind !== 'line_range') {
    if (targetKind === 'import' || replace.trim().startsWith('import ')) {
      const imp = await tryImportPatch(filePath, source, replace, targetSymbol)
      if (imp?.ok) {
        imp.parseValid = await validateParses(filePath, imp.content)
        return imp
      }
    }

    const ast = await tryAstNodeReplace(
      filePath,
      source,
      targetKind,
      targetSymbol,
      replace
    )
    if (ast?.ok) return ast
  }

  // 2. find/replace
  if (find && find.length > 0) {
    const fr = applyFindReplace(filePath, source, find, replace)
    if (!fr.ok && /inline style object/i.test(fr.error ?? '')) {
      return {
        ok: false,
        content: source,
        strategy: 'find_replace',
        linesChanged: 0,
        linesTotal,
        minimalEditScore: 0,
        nodesTouched: 0,
        parseValid: true,
        requiresConfirmation: false,
        error: fr.error,
      }
    }
    if (fr.ok) {
      const content = fr.content
      const linesChanged = countChangedLines(source, content)
      const parseValid = astCapable ? await validateParses(filePath, content) : true
      return {
        ok: true,
        content,
        strategy: 'find_replace',
        linesChanged,
        linesTotal,
        minimalEditScore: minimalEditScore(linesChanged, linesTotal, 'find_replace', 0),
        nodesTouched: 0,
        parseValid,
        requiresConfirmation: false,
        validationNote: fr.error,
      }
    }
  }

  // 3. line-range
  if (lineStart != null && lineEnd != null && replace) {
    const ranged = replaceLines(source, lineStart, lineEnd, replace)
    if (ranged != null) {
      const normalized = normalizeJsxPatchContent(filePath, ranged)
      const linesChanged = countChangedLines(source, normalized)
      const parseValid = astCapable ? await validateParses(filePath, normalized) : true
      return {
        ok: true,
        content: normalized,
        strategy: 'line_range',
        linesChanged,
        linesTotal,
        minimalEditScore: minimalEditScore(linesChanged, linesTotal, 'line_range', 0),
        nodesTouched: 0,
        parseValid,
        requiresConfirmation: linesChanged > linesTotal * 0.25,
      }
    }
  }

  // 4. prepend / append
  if (prepend) {
    const content = normalizeJsxPatchContent(
      filePath,
      prepend + (prepend.endsWith('\n') ? '' : '\n') + source
    )
    return {
      ok: true,
      content,
      strategy: 'prepend',
      linesChanged: prepend.split('\n').length,
      linesTotal,
      minimalEditScore: 75,
      nodesTouched: 0,
      parseValid: astCapable ? await validateParses(filePath, content) : true,
      requiresConfirmation: false,
    }
  }

  if (append) {
    const content = normalizeJsxPatchContent(
      filePath,
      source + (source.endsWith('\n') ? '' : '\n') + append
    )
    return {
      ok: true,
      content,
      strategy: 'append',
      linesChanged: append.split('\n').length,
      linesTotal,
      minimalEditScore: 75,
      nodesTouched: 0,
      parseValid: astCapable ? await validateParses(filePath, content) : true,
      requiresConfirmation: false,
    }
  }

  // 5. full-file (last resort)
  if (fullContent?.trim() && allowFullRewrite) {
    const content = normalizeJsxPatchContent(filePath, fullContent)
    const linesChanged = countChangedLines(source, content)
    const parseValid = astCapable ? await validateParses(filePath, content) : true
    return {
      ok: true,
      content,
      strategy: 'full_file',
      linesChanged,
      linesTotal,
      minimalEditScore: minimalEditScore(linesChanged, linesTotal, 'full_file', 0),
      nodesTouched: 0,
      parseValid,
      requiresConfirmation: true,
      validationNote: 'Full-file rewrite — review entire diff carefully',
    }
  }

  if (fullContent?.trim() && !allowFullRewrite) {
    return {
      ok: false,
      content: source,
      strategy: 'full_file',
      linesChanged: 0,
      linesTotal,
      minimalEditScore: 0,
      nodesTouched: 0,
      parseValid: true,
      requiresConfirmation: true,
      error: 'Full-file rewrite blocked — use find/replace or AST target instead',
    }
  }

  return {
    ok: false,
    content: source,
    strategy: 'find_replace',
    linesChanged: 0,
    linesTotal,
    minimalEditScore: 0,
    nodesTouched: 0,
    parseValid: true,
    requiresConfirmation: false,
    error: 'No applicable surgical strategy',
  }
}
