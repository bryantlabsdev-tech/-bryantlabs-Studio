import type { IndexedPathCatalog } from '@/lib/agent/paths'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { isPathEditable } from '@/lib/agent/safety'
import { listRepoPathsFromDisk } from '@/lib/repo/list-repo-paths'
import { isElectronDesktop } from '@/lib/platform'

export interface ProjectFileMap {
  projectId: string
  /** Paths verified on disk (source of truth for planning). */
  existingPaths: Set<string>
  /** Paths in Dexie index (may be stale). */
  indexedPaths: Set<string>
  /** In index but missing on disk. */
  missingOnDisk: string[]
  /** On disk but not in index (suggest rescan). */
  notInIndex: string[]
  discoveredAt: number
}

export interface PlanDiscoveryDiagnostics {
  filesDiscovered: string[]
  filesToRead?: string[]
  filesToEdit?: string[]
  filesToCreate?: string[]
  filesCreated: string[]
  filesMissing: string[]
  plannerReferencesBlocked: { path: string; reason: string }[]
}

export function createEmptyPlanDiscoveryDiagnostics(): PlanDiscoveryDiagnostics {
  return {
    filesDiscovered: [],
    filesCreated: [],
    filesMissing: [],
    plannerReferencesBlocked: [],
  }
}

/**
 * Build a verified file inventory from disk before planning.
 * Falls back to index-only when disk listing is unavailable (browser).
 */
export async function buildProjectFileMap(
  projectId: string,
  catalog: IndexedPathCatalog
): Promise<ProjectFileMap> {
  const indexedPaths = new Set(catalog.pathSet)
  let diskPaths = new Set<string>()

  if (isElectronDesktop()) {
    const listed = await listRepoPathsFromDisk(projectId)
    if (listed.ok && listed.paths.length > 0) {
      diskPaths = new Set(listed.paths)
    }
  }

  if (diskPaths.size === 0) {
    diskPaths = new Set(indexedPaths)
  }

  const existingPaths = new Set<string>()
  for (const p of diskPaths) {
    if (isPathEditable(p)) existingPaths.add(p)
  }

  const missingOnDisk: string[] = []
  for (const p of indexedPaths) {
    if (!existingPaths.has(p)) missingOnDisk.push(p)
  }

  const notInIndex: string[] = []
  for (const p of existingPaths) {
    if (!indexedPaths.has(p)) notInIndex.push(p)
  }

  return {
    projectId,
    existingPaths,
    indexedPaths,
    missingOnDisk,
    notInIndex,
    discoveredAt: Date.now(),
  }
}

export function buildProjectFileMapPromptBlock(
  fileMap: ProjectFileMap,
  maxPaths = 120
): string {
  const paths = [...fileMap.existingPaths].sort().slice(0, maxPaths)
  const missing =
    fileMap.missingOnDisk.length > 0
      ? fileMap.missingOnDisk.slice(0, 12).join(', ')
      : '(none)'

  return `VERIFIED PROJECT FILE MAP (exists on disk — planner may ONLY reference these for reads/inspections):
${paths.join('\n')}

Stale index entries missing on disk: ${missing}

RULES:
- READ_EXISTING mode: every path in steps/filesLikelyChanged MUST appear in the list above (exact path).
- CREATE_NEW mode: new paths require "newFile": true on filesLikelyChanged ONLY — do not read/inspect until created.
- NEVER invent paths like Button0.tsx, Button1.tsx, or other numbered components unless the user named them.`
}

export function pathExistsInFileMap(fileMap: ProjectFileMap, path: string): boolean {
  const norm = normalizeRepoPath(path)
  return norm ? fileMap.existingPaths.has(norm) : false
}

export function recordDiscoveredFiles(
  diag: PlanDiscoveryDiagnostics,
  fileMap: ProjectFileMap
): PlanDiscoveryDiagnostics {
  return {
    ...diag,
    filesDiscovered: [...fileMap.existingPaths].sort(),
  }
}
