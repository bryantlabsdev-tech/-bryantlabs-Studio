import type { SymbolEntry, SymbolGraphEdge, SymbolGraphSnapshot, SymbolKind } from '@/types/symbol-graph'
import { ensureSemanticHost } from '@/lib/semantic/project-host'
import { getDocumentSymbols } from '@/lib/semantic/language-service'
import { getRepoGraph } from '@/lib/repo/graph'
import { db } from '@/db/database'
import { generateId } from '@/lib/utils'

function kindFromPath(path: string, name: string): SymbolKind {
  if (/^use[A-Z]/.test(name)) return 'hook'
  if (path.includes('/pages/') || path.includes('/app/')) return 'component'
  if (/^[A-Z]/.test(name) && /\.(tsx|jsx)$/.test(path)) return 'component'
  return 'unknown'
}

export async function buildSymbolGraph(projectId: string): Promise<SymbolGraphSnapshot> {
  const host = await ensureSemanticHost(projectId)
  const fileNames = host.getFileNames().slice(0, 200)

  const symbols: SymbolEntry[] = []
  const fileIndex: Record<string, string[]> = {}

  for (const file of fileNames) {
    const docSyms = await getDocumentSymbols(projectId, file)
    const ids: string[] = []
    for (const s of docSyms) {
      const id = generateId()
      const kind = s.kind !== 'unknown' ? s.kind : kindFromPath(file, s.name)
      const entry: SymbolEntry = {
        id,
        name: s.name,
        kind,
        file,
        location: {
          file,
          line: s.line,
          column: s.column,
          endLine: s.line,
          endColumn: s.column + s.name.length,
        },
      }
      symbols.push(entry)
      ids.push(id)
    }
    fileIndex[file] = ids
  }

  const edges: SymbolGraphEdge[] = []
  const repoGraph = await getRepoGraph(projectId)
  if (repoGraph) {
    for (const edge of repoGraph.edges) {
      if (edge.type === 'import') {
        edges.push({ from: edge.from, to: edge.to, kind: 'import' })
      }
    }
  }

  const snapshot: SymbolGraphSnapshot = {
    projectId,
    builtAt: Date.now(),
    symbols,
    edges,
    fileIndex,
  }

  await db.symbolGraph.put(snapshot)
  const meta = await db.repoMeta.get(projectId)
  if (meta) {
    await db.repoMeta.put({
      ...meta,
      symbolGraphBuiltAt: snapshot.builtAt,
      symbolGraphSymbolCount: symbols.length,
    })
  }

  return snapshot
}

export async function getSymbolGraph(projectId: string): Promise<SymbolGraphSnapshot | null> {
  const cached = await db.symbolGraph.get(projectId)
  if (cached) return cached
  const files = await db.repoFiles.where('projectId').equals(projectId).count()
  if (files === 0) return null
  try {
    return await buildSymbolGraph(projectId)
  } catch {
    return null
  }
}

export function getSymbolsForFile(
  graph: SymbolGraphSnapshot,
  filePath: string
): SymbolEntry[] {
  const norm = filePath.replace(/\\/g, '/')
  const ids = graph.fileIndex[norm] ?? []
  return ids.map((id) => graph.symbols.find((s) => s.id === id)!).filter(Boolean)
}

export function getRelatedSymbols(
  graph: SymbolGraphSnapshot,
  filePath: string,
  max = 12
): SymbolEntry[] {
  const norm = filePath.replace(/\\/g, '/')
  const inFile = getSymbolsForFile(graph, norm)
  const imported = graph.edges
    .filter((e) => e.from === norm && e.kind === 'import')
    .map((e) => e.to)
  const fromDeps = imported.flatMap((p) => getSymbolsForFile(graph, p).slice(0, 4))
  const sameName = graph.symbols.filter(
    (s) => s.file !== norm && inFile.some((f) => f.name === s.name)
  )
  return [...inFile, ...fromDeps, ...sameName].slice(0, max)
}

export function getSymbolGraphSummary(graph: SymbolGraphSnapshot, activeFile?: string): string {
  const byKind: Record<string, number> = {}
  for (const s of graph.symbols) {
    byKind[s.kind] = (byKind[s.kind] ?? 0) + 1
  }
  const lines = [
    `Semantic index: ${graph.symbols.length} symbols across ${Object.keys(graph.fileIndex).length} files`,
    `Kinds: ${Object.entries(byKind)
      .map(([k, n]) => `${k} ${n}`)
      .join(', ')}`,
  ]
  if (activeFile) {
    const local = getSymbolsForFile(graph, activeFile)
    if (local.length) {
      lines.push(
        `Active file symbols: ${local
          .slice(0, 8)
          .map((s) => `${s.name} (${s.kind})`)
          .join(', ')}`
      )
    }
  }
  return lines.join('\n')
}

export async function getSemanticContextForFile(
  projectId: string,
  filePath: string
): Promise<string> {
  const graph = await getSymbolGraph(projectId)
  if (!graph) return ''
  const related = getRelatedSymbols(graph, filePath, 10)
  const local = getSymbolsForFile(graph, filePath)
  const parts = [getSymbolGraphSummary(graph, filePath)]
  if (local.length) {
    parts.push(
      'Local symbols:',
      ...local.slice(0, 12).map((s) => `- \`${s.name}\` (${s.kind}) L${s.location.line}`)
    )
  }
  if (related.length > local.length) {
    parts.push(
      'Related symbols:',
      ...related
        .filter((s) => !local.includes(s))
        .slice(0, 8)
        .map((s) => `- \`${s.name}\` in \`${s.file}\` (${s.kind})`)
    )
  }
  return parts.join('\n')
}
