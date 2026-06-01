import type { AgentPlan } from '@/types/agent'
import { loadFileContentFromIndex } from '@/lib/agent/patch'
import { readProjectFile } from '@/lib/ide/files'
import {
  buildAgentRunContextBlock,
  buildProjectStructureSummary,
  type AgentRunContextInput,
} from '@/lib/agent/agent-run-context'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
import {
  pathExistsInFileMap,
  type ProjectFileMap,
} from '@/lib/agent/project-file-map'
import {
  AGENT_PRE_EDIT_EXCERPT_CHARS,
  AGENT_PRE_EDIT_MAX_FILES,
} from '@/lib/agent/agent-behavior'

export interface PreEditScanResult {
  /** Short summary for prompts and UI */
  summary: string
  inspectedPaths: string[]
  structureSummary: string
}

async function loadExcerpt(
  projectId: string,
  path: string,
  maxChars: number
): Promise<string | null> {
  const indexed = await loadFileContentFromIndex(projectId, path)
  let content = indexed
  if (content == null) {
    const res = await readProjectFile(projectId, path)
    if (!res.ok || res.content == null) return null
    content = res.content
  }
  const trimmed = content.trim()
  if (!trimmed) return '(empty file)'
  if (trimmed.length <= maxChars) return trimmed
  return `${trimmed.slice(0, maxChars)}\n… (${trimmed.length} chars total)`
}

export type PreEditScanLog = (message: string) => void

/**
 * Focused repo scan before the tool loop: structure snapshot + planned file excerpts.
 * Does not replace read_file in the loop — gives the model a grounded starting point.
 */
export async function runPreEditScan(opts: {
  projectId: string
  plan: AgentPlan
  catalog: IndexedPathCatalog
  fileMap?: ProjectFileMap
  log?: PreEditScanLog
}): Promise<PreEditScanResult> {
  const { projectId, plan, catalog, fileMap, log } = opts
  const structureSummary = buildProjectStructureSummary(catalog)

  log?.('Scanning project structure…')

  const paths = [
    ...new Set(
      plan.filesLikelyChanged
        .filter((f) => !f.newFile)
        .map((f) => f.path.replace(/\\/g, '/').replace(/^\.\//, ''))
        .filter(Boolean)
    ),
  ].slice(0, AGENT_PRE_EDIT_MAX_FILES)

  const inspectedPaths: string[] = []
  const excerpts: string[] = []
  const skippedMissing: string[] = []

  for (const path of paths) {
    if (fileMap && !pathExistsInFileMap(fileMap, path)) {
      skippedMissing.push(path)
      log?.(`Skipping ${path.split('/').pop() ?? path} — not on disk (schedule create_file first)`)
      continue
    }
    const label = path.split('/').pop() ?? path
    log?.(`Inspecting ${label}…`)
    const excerpt = await loadExcerpt(projectId, path, AGENT_PRE_EDIT_EXCERPT_CHARS)
    if (excerpt != null) {
      inspectedPaths.push(path)
      excerpts.push(`#### ${path}\n\`\`\`\n${excerpt}\n\`\`\``)
    } else {
      log?.(`Could not read ${label} (missing from index/disk)`)
    }
  }

  const summaryParts = [
    structureSummary,
    inspectedPaths.length
      ? `Pre-read ${inspectedPaths.length} planned file(s): ${inspectedPaths.map((p) => p.split('/').pop()).join(', ')}`
      : 'No planned files could be pre-read — use read_file before edit_file.',
  ]
  if (skippedMissing.length) {
    summaryParts.push(
      `Skipped ${skippedMissing.length} non-existent path(s): ${skippedMissing.join(', ')} — create_file before read/inspect.`
    )
  }
  if (excerpts.length) {
    summaryParts.push('', ...excerpts)
  }

  return {
    summary: summaryParts.join('\n'),
    inspectedPaths,
    structureSummary,
  }
}

export function mergePreEditIntoContext(
  input: AgentRunContextInput,
  scan: PreEditScanResult
): string {
  return buildAgentRunContextBlock({
    ...input,
    preEditScanSummary: scan.summary,
  })
}
