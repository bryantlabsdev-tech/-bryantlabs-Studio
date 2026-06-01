import type { AgentPlan, AgentPlanFile } from '@/types/agent'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
import { rankRetrievalHits, type RankedRetrievalHit } from '@/lib/agent/retrieval-context'

/** Extract PascalCase component token from a hallucinated path like src/Counter.tsx */
export function componentTokenFromPath(path: string): string | null {
  const base = path.replace(/\\/g, '/').split('/').pop() ?? ''
  const name = base.replace(/\.(tsx|jsx|ts|js)$/i, '')
  if (/^[A-Z][A-Za-z0-9]*$/.test(name)) return name
  return null
}

/** Paths that look like invented React component files (not yet verified). */
export function isInferredComponentPath(path: string): boolean {
  return componentTokenFromPath(path) != null
}

function featureTokensFromTask(task: string): string[] {
  const tokens = task
    .toLowerCase()
    .match(/\b[a-z][a-z0-9]{2,}\b/g)
  return [...new Set(tokens ?? [])].filter(
    (t) => !/^(the|and|with|for|this|that|add|button|reset|app|file)$/i.test(t)
  )
}

/**
 * Map a hallucinated component path to an existing indexed file via hybrid retrieval.
 * Does NOT convert symbols to paths — only picks from real index hits.
 */
export async function semanticRemapToIndexedFile(
  projectId: string,
  requestedPath: string,
  task: string,
  catalog: IndexedPathCatalog
): Promise<{
  path: string
  reason: string
  hit: RankedRetrievalHit
} | null> {
  const component = componentTokenFromPath(requestedPath)
  const features = featureTokensFromTask(task)
  const query = [task, component, ...features].filter(Boolean).join(' ').trim()

  const hits = await rankRetrievalHits(projectId, query, { maxHits: 8 })
  for (const hit of hits) {
    if (!catalog.pathSet.has(hit.path)) continue
    if (hit.path === requestedPath.replace(/\\/g, '/')) continue
    const sameBase =
      hit.path.split('/').pop()?.toLowerCase() ===
      requestedPath.split('/').pop()?.toLowerCase()
    if (sameBase) continue

    return {
      path: hit.path,
      reason: component
        ? `Semantic remap: "${component}" feature → ${hit.path} (${hit.source ?? 'retrieval'})`
        : `Semantic remap: task context → ${hit.path}`,
      hit,
    }
  }
  return null
}

export async function buildPlanRetrievalGroundingBlock(
  projectId: string,
  task: string,
  catalog: IndexedPathCatalog
): Promise<string> {
  const hits = await rankRetrievalHits(projectId, task, { maxHits: 10 })
  const lines =
    hits.length > 0
      ? hits.map(
          (h, i) =>
            `${i + 1}. ${h.path} (score ${h.score.toFixed(1)}, ${h.source ?? 'search'})${h.snippet ? `\n   ${h.snippet}` : ''}`
        )
      : ['(no retrieval hits — use INDEXED REPOSITORY PATHS only)']

  const appEntry = catalog.entries.find((e) => /^src\/App\.(tsx|jsx)$/.test(e.path))

  return `RETRIEVAL GROUNDING (real indexed files — prefer these over invented component paths):
${lines.join('\n')}

SYMBOLIC NAMES ARE NOT PATHS:
- "Counter", "TodoList", "Settings" are component concepts, NOT file paths
- Do NOT output src/Counter.tsx unless that exact path appears in INDEXED REPOSITORY PATHS
${appEntry ? `- For Vite/React repos, primary surface is often: ${appEntry.path}` : ''}

NEW FILES (UI refactor / componentization):
- Set "newFile": true on filesLikelyChanged entries for paths not in the index
- Valid: src/components/*.tsx, src/**/*.css under src/
- Example: { "path": "src/components/IncrementButton.tsx", "newFile": true, ... }
- Backend paths (api/, server/, services/) are never valid for UI plans`
}

export function buildPlanGroundingFailureMessage(
  task: string,
  rejected: { path: string; reason: string }[],
  semanticSuggestions: RankedRetrievalHit[]
): string {
  const lines = [
    'Could not map request to existing repo files.',
    '',
    'Hallucinated or unindexed paths:',
    ...rejected.map((r) => `- ${r.path}: ${r.reason}`),
  ]
  if (semanticSuggestions.length) {
    lines.push('', 'Suggested indexed files (use these instead):')
    for (const h of semanticSuggestions.slice(0, 6)) {
      lines.push(`- ${h.path}${h.snippet ? ` — ${h.snippet}` : ''}`)
    }
  }
  lines.push('', `Task: ${task.slice(0, 200)}`)
  return lines.join('\n')
}

/** Apply semantic remap to plan files that failed strict resolution. */
export async function enrichPlanWithSemanticRemap(
  plan: AgentPlan,
  projectId: string,
  task: string,
  catalog: IndexedPathCatalog,
  rejected: { path: string; reason: string }[]
): Promise<{ plan: AgentPlan; remapped: { from: string; to: string }[] }> {
  const remapped: { from: string; to: string }[] = []
  const filesLikelyChanged: AgentPlanFile[] = [...plan.filesLikelyChanged]

  for (const r of rejected) {
    const remap = await semanticRemapToIndexedFile(projectId, r.path, task, catalog)
    if (!remap) continue
    if (filesLikelyChanged.some((f) => f.path === remap.path)) continue

    filesLikelyChanged.push({
      path: remap.path,
      reason: remap.reason,
      risk: 'medium',
      pathConfidence: 'INFERRED PATH',
      pathId: remap.path,
      originalPath: r.path,
    })
    remapped.push({ from: r.path, to: remap.path })
  }

  const groundedPaths = new Set(filesLikelyChanged.map((f) => f.path))
  const steps = plan.steps.map((s) => {
    const files = s.files.filter((f) => catalog.pathSet.has(f))
    const remappedFiles = remapped
      .filter((m) => s.files.includes(m.from))
      .map((m) => m.to)
    for (const p of remappedFiles) {
      if (!files.includes(p)) files.push(p)
    }
    return {
      ...s,
      files: [
        ...new Set([...files, ...(files.length === 0 ? [...groundedPaths] : [])]),
      ].slice(0, 6),
      description:
        remapped.length && s.files.some((f) => remapped.some((m) => m.from === f))
          ? `${s.description} (remapped to indexed paths: ${remapped.map((m) => m.to).join(', ')})`
          : s.description,
    }
  })

  return {
    plan: { ...plan, filesLikelyChanged, steps },
    remapped,
  }
}
