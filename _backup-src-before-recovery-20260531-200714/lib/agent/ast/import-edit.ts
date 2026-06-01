import { findAstTargets, replaceSpan, parseSourceFile } from '@/lib/agent/ast/parser'
import type { SurgicalPatchResult } from '@/lib/agent/ast/types'

/** Insert a new import line after the last import, preserving grouping */
export async function insertImportSurgically(
  filePath: string,
  source: string,
  importLine: string
): Promise<SurgicalPatchResult | null> {
  const trimmed = importLine.trim()
  if (!trimmed || source.includes(trimmed)) {
    return null
  }

  const parsed = await parseSourceFile(filePath, source)
  if (!parsed) return null

  const { sf, ts } = parsed
  let lastImportEnd = 0
  let hasImports = false

  sf.forEachChild((node) => {
    if (ts.isImportDeclaration(node)) {
      hasImports = true
      lastImportEnd = Math.max(lastImportEnd, node.getEnd())
    }
  })

  const line = trimmed.endsWith('\n') ? trimmed : `${trimmed}\n`
  let content: string
  if (hasImports) {
    content = source.slice(0, lastImportEnd) + '\n' + line + source.slice(lastImportEnd)
  } else {
    content = line + source
  }

  const lines = source.split('\n')
  const linesChanged = 1

  return {
    ok: true,
    content,
    strategy: 'ast',
    target: {
      kind: 'import',
      symbol: trimmed,
      span: { start: lastImportEnd, end: lastImportEnd, line: 1, column: 1 },
      text: trimmed,
      nodeDescription: 'insert import',
    },
    linesChanged,
    linesTotal: lines.length,
    minimalEditScore: 95,
    nodesTouched: 1,
    parseValid: true,
    requiresConfirmation: false,
  }
}

/** Remove import containing specifier */
export async function removeImportSurgically(
  filePath: string,
  source: string,
  specifier: string
): Promise<SurgicalPatchResult | null> {
  const targets = await findAstTargets(filePath, source, 'import', specifier)
  if (!targets.length) return null

  const target = targets[0]
  let content = replaceSpan(source, target.span, '')
  content = content.replace(/\n\n\n+/g, '\n\n')

  const lines = source.split('\n')
  return {
    ok: true,
    content,
    strategy: 'ast',
    target,
    linesChanged: target.text.split('\n').length,
    linesTotal: lines.length,
    minimalEditScore: 92,
    nodesTouched: 1,
    parseValid: true,
    requiresConfirmation: false,
  }
}

export async function tryImportPatch(
  filePath: string,
  source: string,
  replace: string,
  targetSymbol?: string
): Promise<SurgicalPatchResult | null> {
  if (/^import\s+/.test(replace.trim())) {
    return insertImportSurgically(filePath, source, replace)
  }
  if (targetSymbol && replace.trim() === '') {
    return removeImportSurgically(filePath, source, targetSymbol)
  }
  return null
}
