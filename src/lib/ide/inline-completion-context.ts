import type { editor } from 'monaco-editor'
import { INLINE_COMPLETION_LIMITS } from '@/lib/ide/inline-completion-config'
import { getDocumentSymbols } from '@/lib/semantic/language-service'
import { getSymbolsForFile, getSymbolGraph } from '@/lib/semantic/symbolGraph'
import { languageForPath } from '@/lib/ide/monaco-lang'

const SEMANTIC_LANGS = new Set([
  'typescript',
  'javascript',
  'typescriptreact',
  'javascriptreact',
])

function extractImports(content: string): string[] {
  const out: string[] = []
  for (const m of content.matchAll(
    /import\s+(?:type\s+)?(?:[\w*{}\s,]+\s+from\s+)?['"]([^'"]+)['"]/g
  )) {
    out.push(m[1])
  }
  return [...new Set(out)].slice(0, 8)
}

export function getPrefixSuffixAtPosition(
  model: editor.ITextModel,
  position: { lineNumber: number; column: number }
): {
  prefix: string
  suffix: string
  linePrefix: string
  lineSuffix: string
} {
  const { prefixLines, suffixLines, maxPrefixChars, maxSuffixChars } = INLINE_COMPLETION_LIMITS
  const startLine = Math.max(1, position.lineNumber - prefixLines)
  const endLine = Math.min(model.getLineCount(), position.lineNumber + suffixLines)

  const prefixRange = {
    startLineNumber: startLine,
    startColumn: 1,
    endLineNumber: position.lineNumber,
    endColumn: position.column,
  }
  const suffixRange = {
    startLineNumber: position.lineNumber,
    startColumn: position.column,
    endLineNumber: endLine,
    endColumn: model.getLineMaxColumn(endLine),
  }

  let prefix = model.getValueInRange(prefixRange)
  let suffix = model.getValueInRange(suffixRange)
  if (prefix.length > maxPrefixChars) prefix = prefix.slice(-maxPrefixChars)
  if (suffix.length > maxSuffixChars) suffix = suffix.slice(0, maxSuffixChars)

  const line = model.getLineContent(position.lineNumber)
  const linePrefix = line.slice(0, position.column - 1)
  const lineSuffix = line.slice(position.column - 1)

  return { prefix, suffix, linePrefix, lineSuffix }
}

export async function buildInlineCompletionContext(
  projectId: string | null,
  filePath: string,
  fileContent: string,
  position: { lineNumber: number; column: number },
  prefix: string,
  suffix: string
): Promise<string> {
  const norm = filePath.replace(/\\/g, '/')
  const lang = languageForPath(filePath)
  const lines: string[] = [
    `File: ${norm}`,
    `Language: ${lang}`,
    `Cursor: line ${position.lineNumber}, column ${position.column}`,
  ]

  const imports = extractImports(fileContent)
  if (imports.length) {
    lines.push('Imports:', ...imports.map((i) => `- ${i}`))
  }

  if (projectId && SEMANTIC_LANGS.has(lang)) {
    try {
      const graph = await getSymbolGraph(projectId)
      if (graph) {
        const inFile = getSymbolsForFile(graph, norm)
        const near = inFile
          .filter((s) => s.location.line <= position.lineNumber)
          .sort((a, b) => b.location.line - a.location.line)
          .slice(0, 6)
        if (near.length) {
          lines.push('Nearby symbols:')
          for (const s of near) {
            lines.push(`- ${s.name} (${s.kind}) L${s.location.line}`)
          }
        }
      } else {
        const docSyms = await getDocumentSymbols(projectId, norm)
        const near = docSyms
          .filter((s) => s.line <= position.lineNumber)
          .sort((a, b) => b.line - a.line)
          .slice(0, 6)
        if (near.length) {
          lines.push('Symbols in file:')
          for (const s of near) {
            lines.push(`- ${s.name} (${s.kind}) L${s.line}`)
          }
        }
      }
    } catch {
      /* semantic optional */
    }
  }

  lines.push('', '--- prefix (cursor at end) ---', prefix)
  lines.push('', '--- suffix (starts at cursor) ---', suffix)

  let block = lines.join('\n')
  if (block.length > INLINE_COMPLETION_LIMITS.maxContextChars) {
    block = block.slice(0, INLINE_COMPLETION_LIMITS.maxContextChars) + '\n…'
  }
  return block
}
