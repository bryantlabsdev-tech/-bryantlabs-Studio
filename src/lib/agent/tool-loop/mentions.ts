import { loadIndexedPathCatalog, resolveIndexedPath } from '@/lib/agent/paths'

/** Parse @path mentions from user task (Cursor-style). */
export function parseAtMentions(text: string): string[] {
  const paths: string[] = []
  const re = /@([^\s@]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const raw = m[1].replace(/^['"]|['"]$/g, '')
    if (raw && !paths.includes(raw)) paths.push(raw)
  }
  return paths
}

export async function resolveAtMentions(
  projectId: string,
  mentions: string[]
): Promise<string[]> {
  if (!mentions.length) return []
  const catalog = await loadIndexedPathCatalog(projectId)
  const resolved: string[] = []
  for (const m of mentions) {
    const r = resolveIndexedPath(m, catalog)
    if (r.resolvedPath) resolved.push(r.resolvedPath)
    else if (catalog.pathSet.has(m.replace(/^\//, ''))) {
      resolved.push(m.replace(/^\//, ''))
    }
  }
  return [...new Set(resolved)]
}

export function buildMentionsPromptNote(paths: string[]): string {
  if (!paths.length) return ''
  return `\nUser referenced files (prioritize these): ${paths.join(', ')}`
}
