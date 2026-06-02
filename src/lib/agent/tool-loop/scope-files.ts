import { loadIndexedPathCatalog, resolveIndexedPath } from '@/lib/agent/paths'

const SCOPE_CLAUSE =
  /\bonly\s+(?:edit|modify|change|update|touch)\s+([^.!?\n]+)/gi

const FIX_ONLY_CLAUSE = /\bfix\s+only\s+([^.!?\n]+)/gi

const EDIT_ONLY_CLAUSE =
  /\b(?:edit|modify|change)\s+only\s+([^.!?\n]+)/gi

const DO_NOT_EDIT_ELSE = /\b(?:do\s+not|don't|never)\s+edit\b/i

/** Pull explicit file paths from "only edit X and Y" style instructions. */
export function extractScopedEditFiles(text: string): string[] {
  const found: string[] = []

  const addFromFragment = (fragment: string) => {
    const cleaned = fragment.replace(/[`'"]/g, '').trim()
    const parts = cleaned.split(/\s+and\s+|\s*,\s*|\s*&\s*/i)
    for (const part of parts) {
      const p = part.trim()
      if (!p) continue
      const m = p.match(
        /^([\w./-]+\.(?:tsx?|jsx?|css|scss|json|html|md|vue|svelte))$/i
      )
      if (m) {
        pushPath(found, m[1])
        continue
      }
      if (p.includes('/')) {
        pushPath(found, p)
      }
    }
    const embedded =
      /([\w./-]+\.(?:tsx?|jsx?|css|scss|json|html|md|vue|svelte))/gi
    let m: RegExpExecArray | null
    while ((m = embedded.exec(fragment)) !== null) {
      pushPath(found, m[1])
    }
  }

  let match: RegExpExecArray | null
  const scopeRe = new RegExp(SCOPE_CLAUSE.source, 'gi')
  while ((match = scopeRe.exec(text)) !== null) {
    addFromFragment(match[1])
  }
  const editOnlyRe = new RegExp(EDIT_ONLY_CLAUSE.source, 'gi')
  while ((match = editOnlyRe.exec(text)) !== null) {
    addFromFragment(match[1])
  }
  const fixOnlyRe = new RegExp(FIX_ONLY_CLAUSE.source, 'gi')
  while ((match = fixOnlyRe.exec(text)) !== null) {
    addFromFragment(match[1])
  }

  return found
}

function pushPath(list: string[], raw: string) {
  const path = raw.replace(/^\.\//, '').replace(/^\/+/, '')
  if (path && !list.includes(path)) list.push(path)
}

export function hasScopedEditRestriction(text: string): boolean {
  if (DO_NOT_EDIT_ELSE.test(text)) return true
  return extractScopedEditFiles(text).length > 0
}

/** Union explicit path scopes (user + constraint policy). */
export function mergeAllowedEditScopes(
  ...lists: (string[] | null | undefined)[]
): string[] {
  const out = new Set<string>()
  for (const list of lists) {
    for (const p of list ?? []) {
      const norm = p.replace(/\\/g, '/').replace(/^\.\//, '')
      if (norm) out.add(norm)
    }
  }
  return [...out]
}

/** Resolve scoped paths against the project index; drop unknown paths. */
export async function resolveScopedEditFiles(
  projectId: string,
  objective: string,
  mentionPaths: string[]
): Promise<string[]> {
  const catalog = await loadIndexedPathCatalog(projectId)
  const raw = [...new Set([...mentionPaths, ...extractScopedEditFiles(objective)])]
  const resolved: string[] = []

  for (const m of raw) {
    const r = resolveIndexedPath(m, catalog)
    if (r.resolvedPath) {
      if (!resolved.includes(r.resolvedPath)) resolved.push(r.resolvedPath)
      continue
    }
    const norm = m.replace(/^\.\//, '').replace(/^\/+/, '')
    if (catalog.pathSet.has(norm) && !resolved.includes(norm)) {
      resolved.push(norm)
    }
  }

  return resolved
}

export function buildScopedFilesPromptBlock(allowedEditFiles: string[]): string {
  if (!allowedEditFiles.length) return ''
  return `
SCOPED EDIT (mandatory):
- You may ONLY edit these files: ${allowedEditFiles.join(', ')}
- Do NOT edit any other path — blocked by the runtime
- First tool calls MUST read each scoped file with a full path argument:
${allowedEditFiles.map((p) => `  read_file: { "tool": "read_file", "args": { "path": "${p}" } }`).join('\n')}
- Then edit with edit_file using the same paths`
}
