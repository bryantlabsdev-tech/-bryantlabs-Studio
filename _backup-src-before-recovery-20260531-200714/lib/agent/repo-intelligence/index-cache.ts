import { db } from '@/db/database'
import type { FileIntelRecord, RepoIntelligenceSnapshot } from '@/types/repo-intelligence'
import { getRepoGraph } from '@/lib/repo/graph'
import { getSymbolGraph } from '@/lib/semantic/symbolGraph'
import { analyzeFile } from '@/lib/repo/analyze'
import { resolveImportSpecifier } from '@/lib/repo/resolve-import'
import { isGeneratedOrBuildArtifact } from '@/lib/repo/source-quality'

const STALE_MS = 10 * 60 * 1000
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>()

function norm(path: string): string {
  return path.replace(/\\/g, '/')
}

async function loadRunStats(projectId: string): Promise<{
  editCounts: Map<string, number>
  failCounts: Map<string, number>
  lastEdited: Map<string, number>
  lastFailed: Map<string, number>
}> {
  const editCounts = new Map<string, number>()
  const failCounts = new Map<string, number>()
  const lastEdited = new Map<string, number>()
  const lastFailed = new Map<string, number>()

  const runs = await db.agentRuns.where('projectId').equals(projectId).reverse().limit(12).toArray()
  for (const run of runs) {
    for (const p of run.appliedEdits ?? []) {
      const n = norm(p)
      editCounts.set(n, (editCounts.get(n) ?? 0) + 1)
      lastEdited.set(n, Math.max(lastEdited.get(n) ?? 0, run.updatedAt))
    }
    for (const r of run.retryHistory ?? []) {
      for (const d of r.diagnostics) {
        if (d.file && d.severity === 'error') {
          const n = norm(d.file)
          failCounts.set(n, (failCounts.get(n) ?? 0) + 1)
          lastFailed.set(n, Math.max(lastFailed.get(n) ?? 0, r.at))
        }
      }
    }
    if (run.lastDiagnostics) {
      for (const d of run.lastDiagnostics) {
        if (d.file && d.severity === 'error') {
          const n = norm(d.file)
          failCounts.set(n, (failCounts.get(n) ?? 0) + 1)
        }
      }
    }
  }

  return { editCounts, failCounts, lastEdited, lastFailed }
}

async function buildSnapshot(projectId: string): Promise<RepoIntelligenceSnapshot> {
  const graph = await getRepoGraph(projectId)
  const sym = await getSymbolGraph(projectId)
  const stats = await loadRunStats(projectId)

  const files: Record<string, FileIntelRecord> = {}
  const componentLinks: RepoIntelligenceSnapshot['componentLinks'] = []

  if (graph) {
    const pathSet = new Set(Object.keys(graph.nodes))
    for (const [path, node] of Object.entries(graph.nodes)) {
      const n = norm(path)
      files[n] = {
        path: n,
        role: node.role,
        exports: node.exports,
        components: node.components,
        hooksUsed: node.hooksUsed,
        hooksDefined: node.hooksDefined,
        imports: node.imports,
        importedBy: node.importedBy,
        editCount: stats.editCounts.get(n) ?? 0,
        failCount: stats.failCounts.get(n) ?? 0,
        lastEditedAt: stats.lastEdited.get(n),
        lastFailedAt: stats.lastFailed.get(n),
      }
    }

    for (const edge of graph.edges) {
      if (edge.type !== 'import') continue
      const fromNode = graph.nodes[edge.from]
      const toNode = graph.nodes[edge.to]
      if (
        fromNode?.role === 'component' ||
        toNode?.role === 'component' ||
        /\.(tsx|jsx)$/.test(edge.from)
      ) {
        componentLinks.push({ from: norm(edge.from), to: norm(edge.to) })
      }
    }

    void pathSet
  } else {
    const records = await db.repoFiles.where('projectId').equals(projectId).toArray()
    const pathSet = new Set(
      records.filter((f) => !isGeneratedOrBuildArtifact(f.path)).map((f) => norm(f.path))
    )
    for (const file of records.slice(0, 400)) {
      if (isGeneratedOrBuildArtifact(file.path)) continue
      const resolve = (from: string, spec: string) =>
        resolveImportSpecifier(from, spec, pathSet)
      const raw = analyzeFile(file, resolve)
      const n = norm(raw.path)
      files[n] = {
        path: n,
        role: raw.role,
        exports: raw.exports,
        components: raw.components,
        hooksUsed: raw.hooksUsed,
        hooksDefined: raw.hooksDefined,
        imports: raw.importsResolved,
        importedBy: [],
        editCount: stats.editCounts.get(n) ?? 0,
        failCount: stats.failCounts.get(n) ?? 0,
        lastEditedAt: stats.lastEdited.get(n),
        lastFailedAt: stats.lastFailed.get(n),
      }
    }
  }

  const hotPaths = [...stats.editCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([p]) => p)

  const failingPaths = [...stats.failCounts.entries()]
    .filter(([, c]) => c > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([p]) => p)

  const snapshot: RepoIntelligenceSnapshot = {
    projectId,
    builtAt: Date.now(),
    symbolCount: sym?.symbols.length ?? 0,
    graphBuiltAt: graph?.builtAt,
    files,
    hotPaths,
    failingPaths,
    componentLinks: componentLinks.slice(0, 80),
  }

  await db.repoIntelligence.put(snapshot)
  return snapshot
}

export async function getRepoIntelligence(
  projectId: string,
  opts?: { force?: boolean }
): Promise<RepoIntelligenceSnapshot | null> {
  if (!projectId) return null
  const cached = await db.repoIntelligence.get(projectId)
  if (
    cached &&
    !opts?.force &&
    Date.now() - cached.builtAt < STALE_MS
  ) {
    return cached
  }
  try {
    return await buildSnapshot(projectId)
  } catch {
    return cached ?? null
  }
}

/** Debounced background refresh — avoids blocking the tool loop */
export function scheduleRepoIntelligenceRefresh(projectId: string, delayMs = 800): void {
  const prev = debounceTimers.get(projectId)
  if (prev) clearTimeout(prev)
  debounceTimers.set(
    projectId,
    setTimeout(() => {
      debounceTimers.delete(projectId)
      void buildSnapshot(projectId).catch(() => {})
    }, delayMs)
  )
}

export async function touchFileIntel(
  projectId: string,
  path: string,
  kind: 'edit' | 'fail'
): Promise<void> {
  const n = norm(path)
  const snap = await db.repoIntelligence.get(projectId)
  if (!snap) {
    scheduleRepoIntelligenceRefresh(projectId, 200)
    return
  }
  const rec = snap.files[n] ?? {
    path: n,
    role: 'unknown',
    exports: [],
    components: [],
    hooksUsed: [],
    hooksDefined: [],
    imports: [],
    importedBy: [],
    editCount: 0,
    failCount: 0,
  }
  if (kind === 'edit') {
    rec.editCount += 1
    rec.lastEditedAt = Date.now()
    if (!snap.hotPaths.includes(n)) snap.hotPaths.unshift(n)
    snap.hotPaths = snap.hotPaths.slice(0, 16)
  } else {
    rec.failCount += 1
    rec.lastFailedAt = Date.now()
    if (!snap.failingPaths.includes(n)) snap.failingPaths.unshift(n)
    snap.failingPaths = snap.failingPaths.slice(0, 16)
  }
  snap.files[n] = rec
  snap.builtAt = Date.now()
  await db.repoIntelligence.put(snap)
}

export async function incrementalReindexFiles(
  projectId: string,
  paths: string[]
): Promise<void> {
  const snap = await db.repoIntelligence.get(projectId)
  if (!snap) return
  const graph = await getRepoGraph(projectId)
  const pathSet = new Set(Object.keys(graph?.nodes ?? snap.files))

  for (const raw of paths) {
    const p = norm(raw)
    const file = await db.repoFiles
      .where('projectId')
      .equals(projectId)
      .filter((f) => norm(f.path) === p)
      .first()
    if (!file) continue
    const resolve = (from: string, spec: string) =>
      resolveImportSpecifier(from, spec, pathSet)
    const analyzed = analyzeFile(file, resolve)
    snap.files[p] = {
      ...(snap.files[p] ?? {
        path: p,
        editCount: 0,
        failCount: 0,
        exports: [],
        components: [],
        hooksUsed: [],
        hooksDefined: [],
        imports: [],
        importedBy: [],
      }),
      role: analyzed.role,
      exports: analyzed.exports,
      components: analyzed.components,
      hooksUsed: analyzed.hooksUsed,
      hooksDefined: analyzed.hooksDefined,
      imports: analyzed.importsResolved,
    }
  }
  snap.builtAt = Date.now()
  await db.repoIntelligence.put(snap)

  const { reindexSemanticPaths } = await import('@/lib/repo/semantic-index')
  void reindexSemanticPaths(projectId, paths).catch(() => {})
}
