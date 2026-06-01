import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'

/**
 * Models often return one-line modules: `import a from 'x'; import b from 'y'; export...`
 * Insert newlines before import/export keywords so TSX preflight can parse.
 */
export function normalizeConcatenatedModuleSource(raw: string): string {
  let s = raw.trim()
  if (!s.includes('; import') && !s.includes('; export')) return s
  s = s.replace(/;\s*(?=import\s)/g, ';\n')
  s = s.replace(/;\s*(?=export\s)/g, ';\n')
  return s
}

export function normalizeAppEntrySourceIfNeeded(path: string, raw: string): string {
  if (!isMainAppEntryPath(path)) return raw
  return normalizeConcatenatedModuleSource(raw)
}
