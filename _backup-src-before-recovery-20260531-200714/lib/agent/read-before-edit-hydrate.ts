import { readProjectFile } from '@/lib/ide/files'
import { loadFileContentFromIndex } from '@/lib/agent/patch'
import type { AgentWorkingMemory } from '@/lib/agent/repo-intelligence/working-memory'
import type { ToolLoopTurn } from '@/types/tool-loop'

export type ReadHydrationLog = (message: string) => void

function fileLabel(path: string): string {
  return path.split('/').pop() ?? path
}

export async function loadPathContent(projectId: string, path: string): Promise<string | null> {
  const indexed = await loadFileContentFromIndex(projectId, path)
  if (indexed != null) return indexed
  const res = await readProjectFile(projectId, path)
  if (!res.ok || res.content == null) return null
  return res.content
}

/**
 * Ensure working memory records a read for `path` before edit_file.
 * Auto-loads from index/disk when missing (template, broad rebuild, retries).
 */
export async function ensureReadSatisfiedForEdit(opts: {
  projectId: string
  path: string
  workingMemory: AgentWorkingMemory
  log?: ReadHydrationLog
}): Promise<{ ok: boolean; message?: string }> {
  const { projectId, path, workingMemory, log } = opts
  const label = fileLabel(path)

  if (workingMemory.hasReadFile(path)) {
    log?.(`Read satisfied for edit_file on ${label}`)
    return { ok: true }
  }

  log?.(`Auto-reading ${label} before edit`)
  const content = await loadPathContent(projectId, path)
  if (content == null) {
    return {
      ok: false,
      message: `Could not auto-read ${path} before edit — file missing or unreadable`,
    }
  }

  workingMemory.recordFileRead(path)
  log?.(`Read satisfied for edit_file on ${label}`)
  return { ok: true }
}

/** Preload reads for planned edit_file steps (deterministic template / tool plan). */
export async function preloadReadsForEditPaths(opts: {
  projectId: string
  paths: string[]
  workingMemory: AgentWorkingMemory
  log?: ReadHydrationLog
  onPreloaded?: (path: string, content: string) => void
}): Promise<{ ok: boolean; failedPath?: string }> {
  const unique = [...new Set(opts.paths.map((p) => p.replace(/\\/g, '/').replace(/^\.\//, '')))].filter(
    Boolean
  )
  for (const path of unique) {
    const content = await loadPathContent(opts.projectId, path)
    if (content == null) {
      return { ok: false, failedPath: path }
    }
    opts.workingMemory.recordFileRead(path)
    opts.onPreloaded?.(path, content)
    opts.log?.(`Pre-read ${fileLabel(path)} for edit`)
  }
  return { ok: true }
}

export function editPathsFromToolSteps(steps: ToolLoopTurn[]): string[] {
  const paths: string[] = []
  for (const step of steps) {
    if (step.tool !== 'edit_file') continue
    const path = step.args?.path
    if (typeof path === 'string' && path.trim()) paths.push(path.trim())
  }
  return paths
}
