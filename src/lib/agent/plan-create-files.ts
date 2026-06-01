import type { AgentPlan } from '@/types/agent'
import { getPlanCreatePaths, normalizePlanWithClassification } from '@/lib/agent/plan-classification'
import { readProjectFile, writeProjectFile } from '@/lib/ide/files'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

function stubContentForPath(path: string): string {
  const lower = path.toLowerCase()
  if (/\.(css|scss)$/.test(lower)) {
    return '/* Created by BryantLabs Agent — content will be filled in */\n'
  }
  if (/\.(tsx|jsx)$/.test(lower)) {
    const base = path.split('/').pop()?.replace(/\.(tsx|jsx)$/, '') ?? 'Component'
    const name = /^[A-Z]/.test(base) ? base : 'Component'
    return `export default function ${name}() {\n  return null\n}\n`
  }
  if (/\.(ts|js|mjs|cjs)$/.test(lower)) {
    return 'export {}\n'
  }
  return ''
}

export interface EnsurePlanFilesResult {
  created: string[]
  skipped: string[]
  errors: { path: string; error: string }[]
}

/**
 * Create placeholder files for create_new_files before the tool loop runs.
 */
export async function ensurePlanScheduledFilesCreated(
  projectId: string,
  plan: AgentPlan
): Promise<EnsurePlanFilesResult> {
  const normalized = normalizePlanWithClassification(plan)
  const paths = getPlanCreatePaths(normalized)
  const created: string[] = []
  const skipped: string[] = []
  const errors: { path: string; error: string }[] = []

  for (const raw of paths) {
    const path = normalizeRepoPath(raw)
    if (!path) continue

    const existing = await readProjectFile(projectId, path)
    if (existing.ok && existing.content != null) {
      skipped.push(path)
      continue
    }

    const res = await writeProjectFile(projectId, path, stubContentForPath(path))
    if (res.ok) {
      created.push(path)
    } else {
      errors.push({ path, error: res.error ?? 'create failed' })
    }
  }

  return { created, skipped, errors }
}
