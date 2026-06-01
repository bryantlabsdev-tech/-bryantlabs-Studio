import type { DevServerStartResult } from '@/types/electron'
import { childPreviewUrl } from '@/lib/dev-server-constants'
import type { CreateBuildStepStatus } from '@/lib/project-creator/create-build-types'

/** Legacy / soft failures — flow should continue with preview when possible */
const SOFT_DEV_SERVER_ERROR =
  /already\s+running|dev\s+server\s+already|eaddrinuse|address\s+already\s+in\s+use|port\s+.*\s+in\s+use/i

export function isDevServerStartSuccess(start?: DevServerStartResult | null): boolean {
  if (!start) return false
  if (start.ok) return true
  if (start.reused || start.alternatePort || start.alternatePortAssigned) return true
  if (start.error && SOFT_DEV_SERVER_ERROR.test(start.error)) return true
  return false
}

export function resolveDevServerPreviewUrl(
  start: DevServerStartResult | undefined,
  fallback: string | null
): string | null {
  if (start?.previewUrl) return start.previewUrl
  if (start?.port) return childPreviewUrl(start.port)
  return fallback
}

export function devServerTimelineOutcome(
  start: DevServerStartResult,
  previewUrl: string | null
): { status: Extract<CreateBuildStepStatus, 'done' | 'warning'>; detail: string } {
  const url = previewUrl ?? (start.port ? childPreviewUrl(start.port) : null)

  if (start.reused) {
    return {
      status: 'done',
      detail: `✓ Reusing dev server${url ? ` on ${url}` : start.port ? ` on port ${start.port}` : ''}`,
    }
  }

  if (start.alternatePortAssigned || start.alternatePort) {
    return {
      status: 'warning',
      detail: `✓ Using alternate port ${start.port ?? '?'}${url ? ` · ${url}` : ''} — continuing Create + Build`,
    }
  }

  if (start.warning) {
    return {
      status: start.ok ? 'done' : 'warning',
      detail: `✓ ${start.warning}`,
    }
  }

  if (start.ok) {
    return {
      status: 'done',
      detail: url ?? 'Dev server running',
    }
  }

  return {
    status: 'warning',
    detail: `✓ Dev server appears to be running${url ? ` at ${url}` : ''} — continuing`,
  }
}
