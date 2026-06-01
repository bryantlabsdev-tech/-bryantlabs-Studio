import {
  isGreenfieldAppPlaceholderShell,
  requiresGreenfieldAppIntegration,
  resolveGreenfieldAppEntryPath,
} from '@/lib/agent/app-tsx-greenfield-placeholder'
import { buildAppAssemblyPlan } from '@/lib/agent/app-tsx-assembly-plan'
import { validateIntegratedGreenfieldApp } from '@/lib/agent/app-tsx-assembly-validation'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export interface GreenfieldCompletionResult {
  complete: boolean
  plannedPaths: string[]
  appliedPaths: string[]
  missingPaths: string[]
  failed: Array<{ path: string; reason: string; provider?: string }>
  appIntegrationRequired?: boolean
}

export const APP_INTEGRATION_REQUIRED_REASON = 'app_integration_required'

export function evaluateGreenfieldCompletion(opts: {
  plannedPaths: string[]
  appliedPaths: string[]
  failures?: Array<{ path: string; reason: string; provider?: string }>
  appEntryContent?: string | null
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
  const failed = [...(opts.failures ?? [])]

  for (const path of missingPaths) {
    if (!failed.some((f) => (normalizeRepoPath(f.path) || f.path) === path)) {
      failed.push({ path, reason: 'not_applied' })
    }
  }

  let complete = missingPaths.length === 0
  let appIntegrationRequired = false

  if (complete && requiresGreenfieldAppIntegration(planned)) {
    const appPath = resolveGreenfieldAppEntryPath(planned)
    const content = opts.appEntryContent
    if (appPath && appliedSet.has(appPath)) {
      if (content == null || !content.trim()) {
        complete = false
        appIntegrationRequired = true
        pushAppIntegrationFailure(failed, appPath, 'app_content_unknown')
      } else if (isGreenfieldAppPlaceholderShell(content)) {
        complete = false
        appIntegrationRequired = true
        pushAppIntegrationFailure(failed, appPath, APP_INTEGRATION_REQUIRED_REASON)
      } else {
        const plan = buildAppAssemblyPlan(planned)
        if (plan) {
          const integration = validateIntegratedGreenfieldApp(content, plan)
          if (!integration.ok) {
            complete = false
            appIntegrationRequired = true
            pushAppIntegrationFailure(
              failed,
              appPath,
              integration.errors[0] ?? APP_INTEGRATION_REQUIRED_REASON
            )
          }
        }
      }
    }
  }

  return {
    complete,
    plannedPaths: planned,
    appliedPaths: [...appliedSet],
    missingPaths,
    failed,
    appIntegrationRequired: appIntegrationRequired || undefined,
  }
}

function pushAppIntegrationFailure(
  failed: Array<{ path: string; reason: string; provider?: string }>,
  appPath: string,
  reason: string
): void {
  const norm = normalizeRepoPath(appPath) || appPath
  const idx = failed.findIndex((f) => (normalizeRepoPath(f.path) || f.path) === norm)
  if (idx >= 0) failed.splice(idx, 1)
  failed.push({ path: norm, reason })
}

export function formatGreenfieldCompletionLog(result: GreenfieldCompletionResult): string {
  if (result.complete) {
    return `[greenfield-completion] status=complete files=${result.appliedPaths.length}`
  }
  const integrationNote = result.appIntegrationRequired
    ? ' appIntegration=required'
    : ''
  return (
    `[greenfield-completion] status=incomplete applied=${result.appliedPaths.length}/` +
    `${result.plannedPaths.length} missing=${result.missingPaths.join(',')}${integrationNote} ` +
    `failed=${result.failed.map((f) => `${f.path}:${f.reason}`).join(';')}`
  )
}

export const GREENFIELD_INCOMPLETE_REASON = 'greenfield_incomplete'
