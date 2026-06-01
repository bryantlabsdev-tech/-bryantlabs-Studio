import type { AssistantMode } from '@/types'
import type { RepoTraceMode } from '@/types/repo'
import type { PerformanceTier } from '@/lib/performance/tier'
import { db } from '@/db/database'
import { buildRepoReasoningContext } from '@/lib/repo/reasoning'
import { getSourcePathsFromHits, searchRepoIndex } from '@/lib/repo/search'

const REPO_AWARE_MODES: AssistantMode[] = [
  'ask-repo',
  'general',
  'debug-error',
  'build-feature',
  'cursor-prompt',
  'supabase-sql',
  'refactor',
  'security',
  'ui-polish',
]

export interface RepoContextOptions {
  traceMode?: RepoTraceMode
  priorityPaths?: string[]
  tier?: PerformanceTier
}

/**
 * Deep repo context: keyword search + import graph + flow traces + snippets.
 */
export async function buildRepoContextBlock(
  projectId: string | null,
  userQuery: string,
  mode: AssistantMode,
  options?: RepoContextOptions
): Promise<string | null> {
  if (!projectId) return null

  const meta = await db.repoMeta.get(projectId)
  if (!meta || meta.status !== 'ready' || meta.fileCount === 0) {
    if (mode === 'ask-repo') {
      return `## Repository Context\n\nNo local repository is indexed. Open **Repository**, select your project folder, and **Scan** (then wait for structure analysis).`
    }
    return null
  }

  if (!REPO_AWARE_MODES.includes(mode) && mode !== 'ask-repo') return null

  const reasoning = await buildRepoReasoningContext(projectId, userQuery, mode, {
    traceMode: options?.traceMode,
    strictGrounding: mode === 'ask-repo',
    priorityPaths: options?.priorityPaths,
    tier: options?.tier,
  })

  if (reasoning) {
    const sourcePaths = [
      ...new Set([...reasoning.seedPaths, ...reasoning.expandedPaths]),
    ].filter((p) => reasoning.hits.find((h) => h.path === p)?.sourceTier !== 'generated')

    const instructions =
      mode === 'ask-repo'
        ? `Strict grounded analysis for **${meta.folderName}**.

Only use VERIFIED EVIDENCE below. Temperature is low — be precise, not creative.

Response headings (required):
- FILES USED (paths + confirmed symbols only)
- CONFIRMED FLOW (evidence-backed imports/flows only)
- POSSIBLE INFERENCE (optional, labeled)
- NOT FOUND (missing pieces — e.g. MongoDB/Axios if not in repo)

Never cite _next/chunks or android asset bundles.`
        : `Use VERIFIED EVIDENCE and structure below. Label [CONFIRMED from repo] vs [LIKELY inferred]. Do not invent APIs/databases absent from evidence.`

    const header = `## Repository Context (local · ${meta.folderName})

${instructions}

**Analysis:** ${meta.graphNodeCount ?? '?'} files · ${meta.graphEdgeCount ?? '?'} import edges · trace: ${reasoning.traceMode}

**Source files for this answer:**
${sourcePaths.map((p) => `- \`${p}\``).join('\n') || '- (run Rescan on Repository page if empty)'}

`

    return header + reasoning.markdown
  }

  const hits = await searchRepoIndex(projectId, userQuery)
  const sourcePaths = getSourcePathsFromHits(hits)
  if (hits.length === 0 && mode !== 'ask-repo') return null

  return `## Repository Context\n\n${sourcePaths.map((p) => `- \`${p}\``).join('\n')}\n\n(Structure analysis pending — click Rescan on Repository page.)`
}

export async function getRepoMeta(projectId: string) {
  return db.repoMeta.get(projectId)
}
