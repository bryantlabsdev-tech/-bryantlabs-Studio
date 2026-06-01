import type { ProjectProfile } from '@/types'
import type { TerminalDiagnostic } from '@/types/workspace'
import type { RelatedFileInfo } from '@/lib/workspace/related-files'
import { getRelatedFilesForPath, loadRelatedSnippets } from '@/lib/workspace/related-files'
import { getRepoGraph, getGraphSummary } from '@/lib/repo/graph'
import { getSymbolGraph, getSymbolGraphSummary } from '@/lib/semantic/symbolGraph'
import { db } from '@/db/database'
import { getActiveTierConfig } from '@/store/usePerformanceStore'

export interface WorkspaceContextInput {
  project: ProjectProfile
  activeFile: string | null
  openTabs: string[]
  selectionPreview?: string
  previewUrl: string
  devServerStatus: string
  diagnostics: TerminalDiagnostic[]
  recentEdits: { path: string; ts: number }[]
  recentActions: { summary: string; ts: number; status: string }[]
  workspaceMemoryNotes: string[]
  userQuery?: string
}

let graphCache: { projectId: string; summary: string; at: number } | null = null
const GRAPH_TTL = 60_000

async function cachedGraphSummary(projectId: string): Promise<string> {
  if (graphCache && graphCache.projectId === projectId && Date.now() - graphCache.at < GRAPH_TTL) {
    return graphCache.summary
  }
  const graph = await getRepoGraph(projectId)
  const summary = graph ? getGraphSummary(graph) : 'No import graph — rescan repository.'
  graphCache = { projectId, summary, at: Date.now() }
  return summary
}

export async function buildWorkspaceContextBlock(
  input: WorkspaceContextInput
): Promise<{ markdown: string; relatedFiles: RelatedFileInfo[]; relatedSnippets: { path: string; content: string }[] }> {
  const { project } = input
  const tierCfg = getActiveTierConfig()
  const meta = await db.repoMeta.get(project.id)

  let relatedFiles: RelatedFileInfo[] = []
  let relatedSnippets: { path: string; content: string }[] = []

  const maxRelated = tierCfg.tier === 'fast' ? 3 : tierCfg.tier === 'balanced' ? 5 : 6
  if (input.activeFile) {
    relatedFiles = await getRelatedFilesForPath(project.id, input.activeFile, maxRelated)
    relatedSnippets = await loadRelatedSnippets(
      project.id,
      [input.activeFile, ...relatedFiles.map((r) => r.path)].slice(0, maxRelated),
      tierCfg.tier === 'fast' ? 500 : 900
    )
  }

  const graphSummary = await cachedGraphSummary(project.id)
  let semanticSummary = ''
  if (tierCfg.includeSemanticGraph) {
    try {
      const symGraph = await getSymbolGraph(project.id)
      if (symGraph) {
        semanticSummary = getSymbolGraphSummary(symGraph, input.activeFile ?? undefined)
      }
    } catch {
      semanticSummary = ''
    }
  }

  const lines: string[] = [
    '## Workspace context (live IDE state)',
    '',
    `**Project:** ${project.name}`,
    meta ? `**Repo:** ${meta.folderName} · ${meta.fileCount} indexed files` : '',
    '',
    '### Active editor',
    `- **File:** ${input.activeFile ?? '(none)'}`,
    `- **Open tabs:** ${input.openTabs.length ? input.openTabs.map((p) => `\`${p}\``).join(', ') : '(none)'}`,
    input.selectionPreview
      ? `- **Selection:** \`${input.selectionPreview.slice(0, 120)}${input.selectionPreview.length > 120 ? '…' : ''}\``
      : '',
    '',
    '### Preview & dev',
    `- **Preview URL:** ${input.previewUrl}`,
    `- **Dev server:** ${input.devServerStatus}`,
    '',
  ]

  if (input.diagnostics.length) {
    lines.push('### Recent errors (terminal / dev server)', '')
    for (const d of input.diagnostics.slice(-6)) {
      lines.push(
        `- [${d.severity}] ${d.filePath ? `\`${d.filePath}\`${d.line ? `:${d.line}` : ''} — ` : ''}${d.message.slice(0, 160)}`
      )
    }
    lines.push('')
  }

  if (input.recentEdits.length) {
    lines.push(
      '### Recently edited',
      input.recentEdits
        .slice(-6)
        .map((e) => `- \`${e.path}\` (${new Date(e.ts).toLocaleTimeString()})`)
        .join('\n'),
      ''
    )
  }

  if (input.recentActions.length) {
    lines.push(
      '### Recent AI actions',
      input.recentActions
        .slice(-5)
        .map((a) => `- [${a.status}] ${a.summary}`)
        .join('\n'),
      ''
    )
  }

  const allMemory = [
    ...project.memoryNotes.slice(-5).map((n) => `[project] ${n}`),
    ...input.workspaceMemoryNotes.slice(-8).map((n) => `[workspace] ${n}`),
  ]
  if (allMemory.length) {
    lines.push('### Memory (follow these preferences)', ...allMemory.map((n) => `- ${n}`), '')
  }

  if (relatedFiles.length) {
    lines.push(
      '### Related files (import graph)',
      ...relatedFiles.map((r) => `- \`${r.path}\` — ${r.reason}`),
      ''
    )
  }

  lines.push('### Repo structure (cached)', graphSummary, '')
  if (semanticSummary) {
    lines.push('### Semantic symbols (TS)', semanticSummary, '')
  }
  lines.push(
    '**Instructions:** Use workspace state above. Prefer open/active file and related imports. Do not invent files absent from repo index.'
  )

  let markdown = lines.join('\n')
  const cap = tierCfg.maxWorkspaceContextChars
  if (markdown.length > cap) {
    markdown = markdown.slice(0, cap) + '\n\n…(workspace context truncated)'
  }

  return { markdown, relatedFiles, relatedSnippets }
}
