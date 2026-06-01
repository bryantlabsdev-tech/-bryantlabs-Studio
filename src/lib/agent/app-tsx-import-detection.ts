/** Escape string for use in RegExp. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * True when source contains a default or named import of `symbol` from one of `importPaths`.
 * Recognizes: import DetailPanel from './components/DetailPanel'
 */
export function hasImportFromModule(
  content: string,
  symbol: string,
  importPaths: string[]
): boolean {
  for (const importPath of importPaths) {
    const escaped = escapeRegExp(importPath)
    const defaultImport = new RegExp(
      `import\\s+${escapeRegExp(symbol)}\\s+from\\s+['"]${escaped}['"]`,
      'm'
    )
    if (defaultImport.test(content)) return true

    const namedImport = new RegExp(
      `import\\s+(?:type\\s+)?\\{[^}]*\\b${escapeRegExp(symbol)}\\b[^}]*\\}\\s+from\\s+['"]${escaped}['"]`,
      'm'
    )
    if (namedImport.test(content)) return true
  }
  return false
}
