/**
 * Multi-file repair batch — groups diagnostics by root cause for coordinated fixes.
 */

import type { StructuredDiagnostic } from '@/types/agent-run'
import type { ErrorFixTarget } from '@/lib/agent/error-fix-target'
import {
  buildProjectDependencyGraph,
  type ProjectDependencyGraph,
} from '@/lib/agent/dependency-graph/project-dependency-graph'
import {
  nextRepairBatch,
  type RepairGroup,
} from '@/lib/agent/dependency-graph/multi-file-repair-grouping'

export interface ErrorFixBatch {
  group: RepairGroup
  targets: ErrorFixTarget[]
  primaryTarget: ErrorFixTarget
  signature: string
}

export function buildErrorFixBatch(opts: {
  diagnostics: StructuredDiagnostic[]
  fileContents: Record<string, string>
}): ErrorFixBatch | null {
  const graph = buildProjectDependencyGraph(opts.fileContents)
  const group = nextRepairBatch(opts.diagnostics, graph)
  if (!group || group.files.length === 0) return null

  const targets: ErrorFixTarget[] = []
  const seen = new Set<string>()
  for (const file of group.files) {
    if (seen.has(file)) continue
    seen.add(file)
    const diag = group.diagnostics.find((d) => d.file === file)
    targets.push({ filePath: file, line: diag?.line })
  }

  const primaryDiag = group.diagnostics.find((d) => d.severity === 'error' && d.file)
  const primaryTarget: ErrorFixTarget = primaryDiag?.file
    ? { filePath: primaryDiag.file, line: primaryDiag.line }
    : targets[0]!

  return {
    group,
    targets,
    primaryTarget,
    signature: group.signature,
  }
}

export function buildErrorFixBatchPromptNote(batch: ErrorFixBatch): string {
  const files = batch.targets.map((t) => t.filePath).join(', ')
  return `
CRITICAL — MULTI-FILE REPAIR BATCH (${batch.group.label}):
- Root cause: ${batch.group.rootCause}
- Repair these files together in this cycle: ${files}
- Primary error file: ${batch.primaryTarget.filePath}
- Use surgical find+replace per file; do not rewrite unrelated files.
- After edits, all listed files must compile together.`
}

export function getErrorFixAllowedPathsFromBatch(
  batch: ErrorFixBatch,
  catalogPaths: Set<string>
): string[] {
  return batch.targets
    .map((t) => t.filePath.replace(/\\/g, '/'))
    .filter((p) => catalogPaths.has(p))
}
