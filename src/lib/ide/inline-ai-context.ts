import type { ProjectProfile } from '@/types'
import type { SelectionRange } from '@/lib/ide/selection-range'
import { getSurroundingContext } from '@/lib/ide/selection-range'
import { getSymbolGraph, getSymbolsForFile } from '@/lib/semantic/symbolGraph'
import { getRepoGraph } from '@/lib/repo/graph'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { getDiagnosticsForFile } from '@/lib/performance/diagnostics-incremental'

const MAX_SYMBOLS = 14
const MAX_DIAG = 4
const MAX_IMPORTS = 8

/** Focused inline context — no full repo reasoning */
export async function buildInlineAiContext(
  project: ProjectProfile,
  filePath: string,
  fileContent: string,
  range: SelectionRange,
  selectionText: string
): Promise<string> {
  const norm = filePath.replace(/\\/g, '/')
  const { before, after } = getSurroundingContext(fileContent, range, 10)

  const lines: string[] = [
    `## Inline edit context`,
    `**Project:** ${project.name}`,
    `**File:** \`${norm}\``,
    '',
    '### Surrounding code',
    '```',
    before.slice(-1200),
    '```',
    '**[SELECTION]**',
    '```',
    selectionText.slice(0, 4000),
    '```',
    '```',
    after.slice(0, 1200),
    '```',
  ]

  try {
    const graph = await getSymbolGraph(project.id)
    if (graph) {
      const syms = getSymbolsForFile(graph, norm).slice(0, MAX_SYMBOLS)
      if (syms.length) {
        lines.push('', '### Symbols in file')
        for (const s of syms) {
          lines.push(`- \`${s.name}\` (${s.kind}) L${s.location.line}`)
        }
      }
    }
  } catch {
    /* semantic optional */
  }

  try {
    const repo = await getRepoGraph(project.id)
    const node = repo?.nodes[norm]
    if (node?.imports.length) {
      lines.push('', '### Local imports')
      for (const imp of node.imports.slice(0, MAX_IMPORTS)) {
        lines.push(`- \`${imp}\``)
      }
    }
  } catch {
    /* graph optional */
  }

  const diags = [
    ...useWorkspaceStore.getState().diagnostics.filter((d) => d.filePath === norm),
    ...getDiagnosticsForFile(norm),
  ].slice(0, MAX_DIAG)

  if (diags.length) {
    lines.push('', '### Related diagnostics')
    for (const d of diags) {
      lines.push(`- [${d.severity}] ${d.message.slice(0, 120)}`)
    }
  }

  if (project.memoryNotes.length) {
    lines.push('', '### Project memory')
    for (const n of project.memoryNotes.slice(-3)) {
      lines.push(`- ${n}`)
    }
  }

  lines.push(
    '',
    '**Rules:** Edit ONLY the selection. Match indentation. No markdown fences in code output.'
  )

  let md = lines.join('\n')
  if (md.length > 5500) md = md.slice(0, 5500) + '\n…(truncated)'
  return md
}
