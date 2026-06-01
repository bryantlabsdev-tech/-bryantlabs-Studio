import type { AssistantMode } from '@/types'
import type { RepoGraphSnapshot, RepoSearchHit, RepoTraceMode } from '@/types/repo'
import { getActiveTierConfig } from '@/store/usePerformanceStore'
import type { PerformanceTier } from '@/lib/performance/tier'
import { getTierConfig } from '@/lib/performance/tier'
import { buildEvidencePack, formatEvidencePackMarkdown } from '@/lib/repo/grounding'
import { db } from '@/db/database'
import {
  ensureRepoGraph,
  formatDependencySubgraph,
  getGraphSummary,
  getRelatedPaths,
} from '@/lib/repo/graph'
import { getSourcePathsFromHits, searchRepoIndex, tokenizeQuery } from '@/lib/repo/search'

const EVENT_QUERY_RE =
  /\b(event|onclick|handler|submit|press|dispatch|callback|flow|trigger|emit)\b/i
const STATE_QUERY_RE =
  /\b(state|store|context|usestate|reducer|zustand|data flow|props?)\b/i
const IMPORT_QUERY_RE =
  /\b(import|depend|dependency|graph|chain)\b/i

export function detectTraceMode(query: string, explicit?: RepoTraceMode): RepoTraceMode {
  if (explicit && explicit !== 'auto') return explicit
  if (EVENT_QUERY_RE.test(query)) return 'event'
  if (STATE_QUERY_RE.test(query)) return 'state'
  if (IMPORT_QUERY_RE.test(query)) return 'imports'
  return 'related'
}

function formatSnippetsForPaths(
  paths: string[],
  hits: RepoSearchHit[],
  maxChars: number,
  perFileMax = 600
): string {
  const hitByPath = new Map(hits.map((h) => [h.path, h]))
  const parts: string[] = []
  let used = 0

  for (const path of paths) {
    const hit = hitByPath.get(path)
    const snippet =
      hit?.snippets[0] ??
      '(indexed — open file for full body; relationship data is in graph section above)'
    const block = `#### \`${path}\`\n\`\`\`\n${snippet.slice(0, perFileMax)}\n\`\`\``
    if (used + block.length > maxChars) break
    parts.push(block)
    used += block.length
  }

  return parts.join('\n\n')
}

function traceEventFlow(graph: RepoGraphSnapshot, seeds: string[]): string {
  const lines: string[] = ['### Event flow trace']
  const seen = new Set<string>()

  for (const path of seeds) {
    const node = graph.nodes[path]
    if (!node || node.eventSignals.length === 0) continue

    lines.push(`**\`${path}\`**`)
    for (const ev of node.eventSignals) {
      lines.push(`  - signal: \`${ev}\``)
    }

    for (const dep of node.imports) {
      const depNode = graph.nodes[dep]
      if (!depNode || seen.has(dep)) continue
      seen.add(dep)
      if (depNode.eventSignals.length || depNode.role === 'service') {
        lines.push(`  → handler/service chain: \`${dep}\` (${depNode.eventSignals.join(', ') || depNode.role})`)
        for (const down of depNode.imports.slice(0, 3)) {
          if (graph.nodes[down]?.role === 'service') {
            lines.push(`    → \`${down}\``)
          }
        }
      }
    }
    lines.push('')
  }

  if (lines.length === 1) {
    lines.push('No explicit event handlers found in seed files. Expand search or check page/component files.')
  }

  return lines.join('\n')
}

function traceStateFlow(graph: RepoGraphSnapshot, seeds: string[]): string {
  const lines: string[] = ['### State / data flow trace']

  for (const path of seeds) {
    const node = graph.nodes[path]
    if (!node) continue
    if (node.stateSignals.length === 0 && node.hooksUsed.length === 0) continue

    lines.push(`**\`${path}\`** (${node.role})`)
    if (node.stateSignals.length) {
      lines.push(`  - state: ${node.stateSignals.map((s) => `\`${s}\``).join(', ')}`)
    }
    if (node.hooksUsed.length) {
      lines.push(`  - hooks: ${node.hooksUsed.map((h) => `\`${h}\``).join(', ')}`)
    }

    for (const dep of node.imports) {
      const dn = graph.nodes[dep]
      if (!dn) continue
      if (
        dn.role === 'store' ||
        dn.role === 'hook' ||
        dn.stateSignals.length > 0 ||
        dn.hooksDefined.length > 0
      ) {
        lines.push(
          `  → data from \`${dep}\` (${dn.stateSignals.join(', ') || dn.hooksDefined.join(', ') || dn.role})`
        )
      }
    }
    lines.push('')
  }

  if (lines.length === 1) {
    lines.push('No state/hook patterns in seed files. Try files under `store/`, `hooks/`, or components using useContext.')
  }

  return lines.join('\n')
}

function traceImportChains(graph: RepoGraphSnapshot, seeds: string[]): string {
  const lines: string[] = ['### Import dependency chains']

  for (const path of seeds.slice(0, 6)) {
    const node = graph.nodes[path]
    if (!node) continue
    lines.push(`**\`${path}\`**`)
    if (node.imports.length === 0) lines.push('  - (no resolved local imports)')
    for (const imp of node.imports.slice(0, 8)) {
      const child = graph.nodes[imp]
      lines.push(
        `  - imports \`${imp}\`${child ? ` (${child.role}${child.exports.length ? ` · exports ${child.exports.slice(0, 3).join(', ')}` : ''})` : ''}`
      )
    }
    if (node.importedBy.length) {
      lines.push(`  - used by: ${node.importedBy.slice(0, 5).map((p) => `\`${p}\``).join(', ')}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

function componentRelationshipMap(
  graph: RepoGraphSnapshot,
  paths: string[]
): string {
  const lines: string[] = ['### Component / module relationships']

  for (const path of paths) {
    const n = graph.nodes[path]
    if (!n) continue
    if (n.role !== 'component' && n.role !== 'page' && n.components.length === 0) continue

    const compList = n.components.length ? n.components.join(', ') : '(default export)'
    const hookDeps = n.imports.filter((p) => graph.nodes[p]?.role === 'hook')
    const compDeps = n.imports.filter(
      (p) => graph.nodes[p]?.role === 'component' || graph.nodes[p]?.components.length
    )
    const svcDeps = n.imports.filter((p) => graph.nodes[p]?.role === 'service')

    lines.push(`- **\`${path}\`** renders ${compList}`)
    if (compDeps.length) lines.push(`  - UI deps: ${compDeps.map((p) => `\`${p}\``).join(', ')}`)
    if (hookDeps.length) lines.push(`  - hooks: ${hookDeps.map((p) => `\`${p}\``).join(', ')}`)
    if (svcDeps.length) lines.push(`  - services: ${svcDeps.map((p) => `\`${p}\``).join(', ')}`)
  }

  return lines.length > 1 ? lines.join('\n') : ''
}

export interface BuildReasoningOptions {
  traceMode?: RepoTraceMode
  strictGrounding?: boolean
  /** Editor open file + working set — prepended to search seeds */
  priorityPaths?: string[]
  tier?: PerformanceTier
}

export async function buildRepoReasoningContext(
  projectId: string,
  userQuery: string,
  mode: AssistantMode,
  options?: BuildReasoningOptions
): Promise<{
  markdown: string
  hits: RepoSearchHit[]
  seedPaths: string[]
  expandedPaths: string[]
  traceMode: RepoTraceMode
} | null> {
  const meta = await db.repoMeta.get(projectId)
  if (!meta || meta.status !== 'ready' || meta.fileCount === 0) return null

  const tierCfg = options?.tier ? getTierConfig(options.tier) : getActiveTierConfig()
  const maxContext = tierCfg.maxRepoContextChars

  const graph = await ensureRepoGraph(projectId)
  if (!graph) return null

  const traceMode = detectTraceMode(userQuery, options?.traceMode)
  const hits = await searchRepoIndex(projectId, userQuery, tierCfg.maxSearchHits)
  const priority = (options?.priorityPaths ?? []).filter((p) => graph.nodes[p])
  const seedPaths = [
    ...new Set([...priority, ...getSourcePathsFromHits(hits)]),
  ].slice(0, tierCfg.maxSeedPaths)

  const tokens = tokenizeQuery(userQuery)
  if (seedPaths.length === 0 && tokens.length > 0) {
    for (const [path, node] of Object.entries(graph.nodes)) {
      const blob = `${path} ${node.components.join(' ')} ${node.hooksDefined.join(' ')} ${node.servicesUsed.join(' ')}`.toLowerCase()
      if (tokens.some((t) => blob.includes(t))) seedPaths.push(path)
      if (seedPaths.length >= 4) break
    }
  }

  if (seedPaths.length === 0) {
    const hubs = Object.values(graph.nodes)
      .filter((n) => n.importedBy.length >= 2)
      .slice(0, 3)
      .map((n) => n.path)
    seedPaths.push(...hubs)
  }

  const expandDepth = tierCfg.tier === 'fast' ? 1 : traceMode === 'imports' ? 3 : 2
  const expandedPaths = getRelatedPaths(
    graph,
    seedPaths,
    expandDepth,
    tierCfg.maxExpandedPaths
  )
  const allPaths = [...new Set([...seedPaths, ...expandedPaths])]
  const skipHeavyTraces = tierCfg.tier === 'fast'

  const strictGrounding = options?.strictGrounding ?? mode === 'ask-repo'
  const evidence = await buildEvidencePack(projectId, graph, allPaths, userQuery)
  const evidenceBlock = formatEvidencePackMarkdown(evidence, strictGrounding)

  const sections: string[] = [
    evidenceBlock,
    '',
    '---',
    '',
    '## Codebase structure (static analysis)',
    getGraphSummary(graph),
    '',
    strictGrounding
      ? '**Instructions:** Use ONLY VERIFIED EVIDENCE above for factual claims. Structural sections below supplement excerpts — do not invent symbols not listed.'
      : '**Instructions:** Explain actual relationships between these files. Label assumptions [LIKELY inferred]. Do NOT invent databases/APIs not in VERIFIED EVIDENCE.',
    '',
    `**Trace mode:** ${traceMode}`,
    ...(priority.length
      ? [
          `**IDE focus (open / working set):** ${priority.map((p) => `\`${p}\``).join(', ')}`,
        ]
      : []),
    `**Seed files:** ${seedPaths.map((p) => `\`${p}\``).join(', ') || 'none'}`,
    `**Expanded related files:** ${expandedPaths.filter((p) => !seedPaths.includes(p)).map((p) => `\`${p}\``).join(', ') || 'none'}`,
    '',
    '### Dependency graph (selected files)',
    formatDependencySubgraph(graph, allPaths.slice(0, 14)),
  ]

  const relMap = componentRelationshipMap(graph, allPaths)
  if (relMap) sections.push(relMap)

  if (!skipHeavyTraces) {
    if (traceMode === 'event' || traceMode === 'related') {
      sections.push(traceEventFlow(graph, seedPaths.length ? seedPaths : allPaths.slice(0, 5)))
    }
    if (traceMode === 'state' || traceMode === 'related') {
      sections.push(traceStateFlow(graph, seedPaths.length ? seedPaths : allPaths.slice(0, 5)))
    }
    if (traceMode === 'imports' || traceMode === 'related') {
      sections.push(traceImportChains(graph, seedPaths.length ? seedPaths : allPaths.slice(0, 5)))
    }
  }

  const snippetBudget = Math.floor(maxContext * 0.35)
  sections.push(
    '### Key file excerpts',
    formatSnippetsForPaths(
      allPaths.slice(0, tierCfg.maxSnippetPaths),
      hits,
      snippetBudget,
      tierCfg.maxSnippetCharsPerFile
    )
  )

  let markdown = sections.join('\n')
  if (markdown.length > maxContext) {
    markdown = markdown.slice(0, maxContext) + '\n\n…(truncated)'
  }

  return {
    markdown,
    hits,
    seedPaths,
    expandedPaths,
    traceMode,
  }
}
