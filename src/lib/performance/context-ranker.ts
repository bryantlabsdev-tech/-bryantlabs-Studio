import { useEditorStore } from '@/store/useEditorStore'
import { useWorkingSetStore } from '@/store/useWorkingSetStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { getRepoGraph } from '@/lib/repo/graph'
import type { PerformanceTier } from '@/lib/performance/tier'
import { getTierConfig } from '@/lib/performance/tier'

export interface RankedContextFile {
  path: string
  score: number
  reason: string
  maxChars: number
}

function scorePath(
  path: string,
  opts: {
    active: string | null
    openTabs: Set<string>
    working: Set<string>
    recentEdits: Map<string, number>
    errorFiles: Set<string>
    importNeighbors: Set<string>
    queryTokens: string[]
  }
): { score: number; reasons: string[] } {
  let score = 0
  const reasons: string[] = []
  const norm = path.replace(/\\/g, '/')
  const base = norm.split('/').pop() ?? norm

  if (opts.active === norm) {
    score += 100
    reasons.push('active file')
  }
  if (opts.openTabs.has(norm)) {
    score += 40
    reasons.push('open tab')
  }
  if (opts.working.has(norm)) {
    score += 25
    reasons.push('working set')
  }
  const recentTs = opts.recentEdits.get(norm)
  if (recentTs) {
    const ageMin = (Date.now() - recentTs) / 60_000
    score += 15 + Math.max(0, 10 - Math.min(10, ageMin))
    reasons.push('recently edited')
  }
  if (opts.errorFiles.has(norm)) {
    score += 50
    reasons.push('terminal error')
  }
  if (opts.importNeighbors.has(norm)) {
    score += 20
    reasons.push('import related')
  }
  for (const t of opts.queryTokens) {
    if (t.length < 3) continue
    if (norm.toLowerCase().includes(t) || base.toLowerCase().includes(t)) {
      score += 12
      reasons.push(`matches "${t}"`)
      break
    }
  }

  if (/\.(tsx?|jsx?)$/.test(norm)) score += 3
  if (norm.includes('node_modules') || norm.includes('dist/')) score -= 100

  return { score, reasons }
}

export async function rankContextFiles(
  projectId: string,
  userQuery: string,
  tier: PerformanceTier = 'fast'
): Promise<RankedContextFile[]> {
  const cfg = getTierConfig(tier)
  const editor = useEditorStore.getState()
  const active = editor.activePath?.replace(/\\/g, '/') ?? null
  const openTabs = new Set(editor.tabs.map((t) => t.path.replace(/\\/g, '/')))
  const working = new Set(useWorkingSetStore.getState().paths)
  const recentEdits = new Map(
    useWorkspaceStore.getState().recentEdits.map((e) => [e.path.replace(/\\/g, '/'), e.ts])
  )
  const errorFiles = new Set(
    useWorkspaceStore
      .getState()
      .diagnostics.map((d) => d.filePath)
      .filter(Boolean) as string[]
  )

  const importNeighbors = new Set<string>()
  if (active) {
    const graph = await getRepoGraph(projectId)
    if (graph?.nodes[active]) {
      for (const imp of graph.nodes[active].imports) importNeighbors.add(imp)
      for (const by of graph.nodes[active].importedBy) importNeighbors.add(by)
    }
  }

  const queryTokens = userQuery
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2)
    .slice(0, 8)

  const candidatePaths = new Set<string>([
    ...(active ? [active] : []),
    ...openTabs,
    ...working,
    ...errorFiles,
    ...importNeighbors,
  ])

  const ranked: RankedContextFile[] = []
  for (const path of candidatePaths) {
    const { score, reasons } = scorePath(path, {
      active,
      openTabs,
      working,
      recentEdits,
      errorFiles,
      importNeighbors,
      queryTokens,
    })
    if (score <= 0) continue
    ranked.push({
      path,
      score,
      reason: reasons.slice(0, 2).join(', '),
      maxChars:
        path === active
          ? cfg.maxSnippetCharsPerFile
          : Math.floor(cfg.maxSnippetCharsPerFile * 0.7),
    })
  }

  ranked.sort((a, b) => b.score - a.score)
  return ranked.slice(0, cfg.maxPriorityPaths)
}

export function rankedPathsOnly(ranked: RankedContextFile[]): string[] {
  return ranked.map((r) => r.path)
}
