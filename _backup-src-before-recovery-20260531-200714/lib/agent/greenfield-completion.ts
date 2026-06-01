import { normalizeRepoPath } from '@/lib/repo/source-quality'

export interface GreenfieldCompletionResult {
  complete: boolean
  plannedPaths: string[]
  appliedPaths: string[]
  missingPaths: string[]
  failed: Array<{ path: string; reason: string; provider?: string }>
}

export function evaluateGreenfieldCompletion(opts: {
  plannedPaths: string[]
  appliedPaths: string[]
  failures?: Array<{ path: string; reason: string }>
}): GreenfieldCompletionResult {
  const planned = [
    ...new Set(
      opts.plannedPaths.map((p) => normalizeRepoPath(p)).filter((p): p is string => !!p)
    ),
  ]
  const appliedSet = new Set(
    opts.appliedPaths.map((p) => normalizeRepoPath(p)).filter((p): p is string => !!p)
  )
  const missingPaths = planned.filter((p) => !appliedSet.has(p))
  const failed = opts.failures ?? missingPaths.map((path) => ({
    path,
    reason: 'not_applied',
  }))

  return {
    complete: missingPaths.length === 0,
    plannedPaths: planned,
    appliedPaths: [...appliedSet],
    missingPaths,
    failed,
  }
}

export function formatGreenfieldCompletionLog(result: GreenfieldCompletionResult): string {
  if (result.complete) {
    return `[greenfield-completion] status=complete files=${result.appliedPaths.length}`
  }
  return (
    `[greenfield-completion] status=incomplete applied=${result.appliedPaths.length}/` +
    `${result.plannedPaths.length} missing=${result.missingPaths.join(',')} ` +
    `failed=${result.failed.map((f) => `${f.path}:${f.reason}`).join(';')}`
  )
}

export const GREENFIELD_INCOMPLETE_REASON = 'greenfield_incomplete'
