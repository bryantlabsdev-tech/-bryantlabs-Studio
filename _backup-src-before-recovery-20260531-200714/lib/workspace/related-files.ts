import { db } from '@/db/database'
import { getRepoGraph, getRelatedPaths } from '@/lib/repo/graph'

export interface RelatedFileInfo {
  path: string
  reason: string
}

export async function getRelatedFilesForPath(
  projectId: string,
  filePath: string,
  max = 8
): Promise<RelatedFileInfo[]> {
  const graph = await getRepoGraph(projectId)
  if (!graph || !graph.nodes[filePath]) {
    return []
  }

  const node = graph.nodes[filePath]
  const related = getRelatedPaths(graph, [filePath], 2, max + 4).filter((p) => p !== filePath)

  const infos: RelatedFileInfo[] = []
  for (const imp of node.imports.slice(0, 4)) {
    if (graph.nodes[imp]) {
      infos.push({
        path: imp,
        reason: `imported by \`${filePath.split('/').pop()}\``,
      })
    }
  }
  for (const by of node.importedBy.slice(0, 3)) {
    if (!infos.some((i) => i.path === by)) {
      infos.push({ path: by, reason: 'imports this file' })
    }
  }
  for (const p of related) {
    if (infos.length >= max) break
    if (!infos.some((i) => i.path === p)) {
      const n = graph.nodes[p]
      infos.push({
        path: p,
        reason: n ? `${n.role}${n.exports.length ? ` · ${n.exports.slice(0, 2).join(', ')}` : ''}` : 'related',
      })
    }
  }

  return infos.slice(0, max)
}

export async function loadRelatedSnippets(
  projectId: string,
  paths: string[],
  maxCharsPerFile = 1200
): Promise<{ path: string; content: string }[]> {
  const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
  const byPath = new Map(files.map((f) => [f.path, f.content]))
  return paths
    .filter((p) => byPath.has(p))
    .map((p) => ({
      path: p,
      content: (byPath.get(p) ?? '').slice(0, maxCharsPerFile),
    }))
}
