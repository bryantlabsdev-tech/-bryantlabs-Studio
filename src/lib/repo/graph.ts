import type { RepoGraphEdge, RepoGraphNode, RepoGraphSnapshot } from '@/types/repo'
import { analyzeFile } from '@/lib/repo/analyze'
import { resolveImportSpecifier } from '@/lib/repo/resolve-import'
import { isGeneratedOrBuildArtifact } from '@/lib/repo/source-quality'
import { db } from '@/db/database'
import {
  DEFAULT_REPO_GRAPH_TIMEOUT_MS,
  LOG_REPO_GRAPH_TIMEOUT,
  LOG_REPO_GRAPH_TIMEOUT_TIMER_STARTED,
  runTimedStage,
  type TimedStageLogHooks,
} from '@/lib/agent/agent-stage-timeout'

export async function buildRepoGraph(projectId: string): Promise<RepoGraphSnapshot> {
  const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
  const sourceFiles = files.filter((f) => !isGeneratedOrBuildArtifact(f.path))
  const pathSet = new Set(sourceFiles.map((f) => f.path.replace(/\\/g, '/')))

  const resolve = (from: string, spec: string) =>
    resolveImportSpecifier(from, spec, pathSet)

  const nodes: Record<string, RepoGraphNode> = {}
  const edges: RepoGraphEdge[] = []

  for (const file of sourceFiles) {
    const raw = analyzeFile(file, resolve)
    nodes[raw.path] = {
      path: raw.path,
      role: raw.role,
      exports: raw.exports,
      components: raw.components,
      hooksUsed: raw.hooksUsed,
      hooksDefined: raw.hooksDefined,
      servicesUsed: raw.servicesUsed,
      stateSignals: raw.stateSignals,
      eventSignals: raw.eventSignals,
      imports: raw.importsResolved,
      importedBy: [],
    }
    for (const to of raw.importsResolved) {
      edges.push({ from: raw.path, to, type: 'import' })
    }
  }

  for (const edge of edges) {
    if (nodes[edge.to]) {
      if (!nodes[edge.to].importedBy.includes(edge.from)) {
        nodes[edge.to].importedBy.push(edge.from)
      }
    }
  }

  const snapshot: RepoGraphSnapshot = {
    projectId,
    builtAt: Date.now(),
    nodes,
    edges,
  }

  await db.repoGraph.put(snapshot)
  const meta = await db.repoMeta.get(projectId)
  if (meta) {
    await db.repoMeta.put({
      ...meta,
      graphBuiltAt: snapshot.builtAt,
      graphNodeCount: Object.keys(nodes).length,
      graphEdgeCount: edges.length,
    })
  }

  return snapshot
}

export async function buildRepoGraphWithTimeout(
  projectId: string,
  hooks?: TimedStageLogHooks
): Promise<RepoGraphSnapshot> {
  return runTimedStage({
    stage: 'buildRepoGraph',
    timeoutMs: DEFAULT_REPO_GRAPH_TIMEOUT_MS,
    timerStartedLog: LOG_REPO_GRAPH_TIMEOUT_TIMER_STARTED,
    timeoutLog: LOG_REPO_GRAPH_TIMEOUT,
    timeoutCode: 'repo_graph_timeout',
    onLog: hooks?.onLog,
    run: () => buildRepoGraph(projectId),
  })
}

export async function getRepoGraph(projectId: string): Promise<RepoGraphSnapshot | null> {
  return (await db.repoGraph.get(projectId)) ?? null
}

export function getRelatedPaths(
  graph: RepoGraphSnapshot,
  seedPaths: string[],
  depth = 2,
  maxPaths = 24
): string[] {
  const visited = new Set<string>()
  const queue: { path: string; d: number }[] = seedPaths.map((p) => ({ path: p, d: 0 }))
  const result: string[] = []

  while (queue.length > 0 && result.length < maxPaths) {
    const { path, d } = queue.shift()!
    if (visited.has(path)) continue
    visited.add(path)
    if (graph.nodes[path]) result.push(path)

    if (d >= depth) continue
    const node = graph.nodes[path]
    if (!node) continue

    for (const imp of node.imports) {
      if (!visited.has(imp)) queue.push({ path: imp, d: d + 1 })
    }
    for (const by of node.importedBy) {
      if (!visited.has(by)) queue.push({ path: by, d: d + 1 })
    }
  }

  return result
}

export function getGraphSummary(graph: RepoGraphSnapshot): string {
  const nodes = Object.values(graph.nodes)
  const components = nodes.filter((n) => n.role === 'component' || n.components.length > 0)
  const hooks = nodes.filter((n) => n.role === 'hook' || n.hooksDefined.length > 0)
  const services = nodes.filter((n) => n.role === 'service' || n.servicesUsed.length > 0)
  const pages = nodes.filter((n) => n.role === 'page')

  const hubs = [...nodes]
    .sort((a, b) => b.importedBy.length - a.importedBy.length)
    .slice(0, 8)
    .filter((n) => n.importedBy.length > 0)

  const lines = [
    `- **${nodes.length}** source files analyzed`,
    `- **${graph.edges.length}** import edges`,
    `- **${components.length}** component files · **${hooks.length}** hook files · **${services.length}** service/api files · **${pages.length}** pages`,
  ]

  if (hubs.length > 0) {
    lines.push(
      `- Most depended-on: ${hubs.map((h) => `\`${h.path}\` (${h.importedBy.length} importers)`).join(', ')}`
    )
  }

  return lines.join('\n')
}

export function formatDependencySubgraph(
  graph: RepoGraphSnapshot,
  paths: string[]
): string {
  const pathSet = new Set(paths)
  const lines: string[] = []

  for (const path of paths) {
    const node = graph.nodes[path]
    if (!node) continue
    const importers = node.importedBy.filter((p) => pathSet.has(p) || paths.includes(p))
    const imports = node.imports.filter((p) => pathSet.has(p) || paths.includes(p))

    lines.push(`**\`${path}\`** (${node.role})`)
    if (node.components.length) lines.push(`  - components: ${node.components.join(', ')}`)
    if (node.hooksDefined.length) lines.push(`  - hooks defined: ${node.hooksDefined.join(', ')}`)
    if (node.hooksUsed.length) lines.push(`  - hooks used: ${node.hooksUsed.join(', ')}`)
    if (node.servicesUsed.length) lines.push(`  - services: ${node.servicesUsed.join(', ')}`)
    if (imports.length) lines.push(`  - imports → ${imports.map((p) => `\`${p}\``).join(', ')}`)
    if (importers.length) lines.push(`  - imported by ← ${importers.map((p) => `\`${p}\``).join(', ')}`)
    lines.push('')
  }

  return lines.join('\n')
}

export async function ensureRepoGraph(projectId: string): Promise<RepoGraphSnapshot | null> {
  let graph = await getRepoGraph(projectId)
  if (graph) return graph
  const count = await db.repoFiles.where('projectId').equals(projectId).count()
  if (count === 0) return null
  return buildRepoGraph(projectId)
}
