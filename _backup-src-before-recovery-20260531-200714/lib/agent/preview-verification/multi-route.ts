import { inspectPreviewDom } from '@/lib/agent/preview-verification/inspect-preview-dom'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

/** Extract hash routes from objective for basic SPA checks (e.g. #/settings). */
export function extractPreviewHashRoutes(objective: string): string[] {
  const routes = new Set<string>()
  const hashRe = /#(\/[a-z0-9/_-]+)/gi
  let m: RegExpExecArray | null
  while ((m = hashRe.exec(objective)) !== null) {
    routes.add(`#${m[1]}`)
  }
  const named = /\b(?:route|page|path)\s*[:=]\s*['"]?(\/[a-z0-9/_-]+)/gi
  while ((m = named.exec(objective)) !== null) {
    routes.add(m[1].startsWith('#') ? m[1] : m[1])
  }
  return [...routes].slice(0, 4)
}

export interface MultiRoutePreviewResult {
  base: PreviewDomSnapshot
  routes: Array<{ route: string; snapshot: PreviewDomSnapshot }>
  note?: string
}

/**
 * Inspect base preview URL plus optional hash routes (best-effort for SPAs).
 */
export async function inspectPreviewDomMulti(opts: {
  projectId: string
  previewUrl: string | null
  objective?: string
}): Promise<MultiRoutePreviewResult> {
  const base = await inspectPreviewDom({
    projectId: opts.projectId,
    previewUrl: opts.previewUrl,
  })

  const hashRoutes = extractPreviewHashRoutes(opts.objective ?? '')
  const routes: Array<{ route: string; snapshot: PreviewDomSnapshot }> = []

  if (!opts.previewUrl || !hashRoutes.length) {
    return { base, routes }
  }

  for (const route of hashRoutes) {
    const url = opts.previewUrl.includes('#')
      ? opts.previewUrl.replace(/#.*$/, '') + route
      : `${opts.previewUrl.replace(/\/$/, '')}${route.startsWith('#') ? route : `#${route}`}`
    const snapshot = await inspectPreviewDom({
      projectId: opts.projectId,
      previewUrl: url,
    })
    routes.push({ route, snapshot })
  }

  return {
    base,
    routes,
    note:
      routes.length > 0
        ? `Multi-route DOM: inspected base + ${routes.length} hash route(s)`
        : undefined,
  }
}
