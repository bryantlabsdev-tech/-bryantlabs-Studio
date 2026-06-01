import { normalizeRepoPath } from '@/lib/repo/source-quality'

const EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '/index.tsx', '/index.ts', '/index.jsx', '/index.js']

/** Resolve import specifier to an indexed project path, or null */
export function resolveImportSpecifier(
  fromPath: string,
  specifier: string,
  indexedPaths: Set<string>
): string | null {
  const spec = specifier.replace(/['"]/g, '').trim()
  if (!spec || spec.startsWith('http') || spec.startsWith('node:')) return null
  if (!spec.startsWith('.') && !spec.startsWith('@')) return null

  const fromDir = normalizeRepoPath(fromPath).split('/').slice(0, -1)
  const candidates: string[] = []

  if (spec.startsWith('@/')) {
    const rest = spec.slice(2)
    for (const root of ['src', 'app', 'lib', 'components', 'hooks', 'pages']) {
      candidates.push(...resolveBase(root + '/' + rest, indexedPaths))
    }
  } else if (spec.startsWith('.')) {
    const parts = [...fromDir, ...spec.split('/')]
    const resolved: string[] = []
    for (const p of parts) {
      if (p === '.' || p === '') continue
      if (p === '..') resolved.pop()
      else resolved.push(p)
    }
    candidates.push(...resolveBase(resolved.join('/'), indexedPaths))
  }

  for (const c of candidates) {
    if (indexedPaths.has(c)) return c
  }
  return null
}

function resolveBase(base: string, indexedPaths: Set<string>): string[] {
  const out: string[] = []
  const clean = base.replace(/\/+/g, '/').replace(/^\//, '')

  if (indexedPaths.has(clean)) out.push(clean)

  for (const ext of EXTENSIONS) {
    const withExt = clean + ext
    if (indexedPaths.has(withExt)) out.push(withExt)
    if (ext.startsWith('/index')) {
      const dir = clean + ext
      if (indexedPaths.has(dir)) out.push(dir)
    }
  }

  return out
}
