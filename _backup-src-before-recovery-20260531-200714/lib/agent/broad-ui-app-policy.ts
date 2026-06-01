import { containsPlaceholderScaffoldContent } from '@/lib/agent/scaffold-guard'
import {
  buildCalculatorAppTsx,
  buildCalculatorIndexCss,
} from '@/lib/agent/fallback-templates/calculator'
import { isEnhancementIntent } from '@/lib/agent/enhancement-intent'
import {
  isBroadRebuildForFile,
  isBroadRebuildTargetFile,
  isBroadUiRebuildIntent,
  isCalculatorTemplateIntent,
} from '@/lib/agent/jsx-task-intent'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'

const MAX_SIMPLE_APP_CHARS = 4_200

/** Main entry components for demo / app generation tasks. */
export function isMainAppEntryPath(path: string): boolean {
  const p = (normalizeRepoPath(path) || path).toLowerCase()
  return (
    p === 'src/app.tsx' ||
    p === 'src/app.jsx' ||
    p.endsWith('/app.tsx') ||
    p.endsWith('/app.jsx')
  )
}

/**
 * True when existing App.tsx is a small Vite starter, placeholder, or minimal stub
 * (safe to replace wholesale on broad UI rebuild tasks).
 */
export function isSimpleOrPlaceholderAppContent(content: string | undefined): boolean {
  if (content == null || !content.trim()) return true
  const t = content.trim()
  if (t.length > MAX_SIMPLE_APP_CHARS) return false

  const complexSignals = [
    /\breact-router\b/i,
    /\buseReducer\s*\(/i,
    /\bcreateContext\s*\(/i,
    /\bredux\b/i,
    /\bzustand\b/i,
    /\b@tanstack\b/i,
    /\bQueryClient\b/i,
    /export\s+function\s+\w+[\s\S]{0,200}export\s+function\s+\w+/i,
  ]
  if (complexSignals.some((re) => re.test(t))) return false

  const useStateCount = (t.match(/\buseState\b/g) ?? []).length
  if (useStateCount > 8) return false

  if (containsPlaceholderScaffoldContent(t)) return true

  if (/Enter first number|Enter second number|\bnum1\b|\bnum2\b/i.test(t)) return true

  if (/export\s+default\s+function\s+App\b/.test(t)) {
    if (/vite|count is|learn react|click the logos/i.test(t)) return true
    const lines = t.split('\n').length
    if (lines <= 140 && !/calc-grid|calc-shell|dashboard/i.test(t)) return true
  }

  if (t.length < 1_800 && useStateCount <= 4 && /<[A-Za-z][\w.-]*[\s>]/.test(t)) {
    return true
  }

  return false
}

export function shouldUseBroadUiFullContentPolicy(opts: {
  path: string
  objective?: string
  beforeContent?: string
  isTargetedRepair?: boolean
}): boolean {
  if (opts.isTargetedRepair) return false
  if (!isBroadUiRebuildIntent(opts.objective)) return false

  const path = normalizeRepoPath(opts.path) || opts.path

  if (isStylesheetPath(path) && isBroadRebuildTargetFile(path)) {
    return true
  }

  if (isMainAppEntryPath(path) && isBroadRebuildForFile(path, opts.objective)) {
    if (isEnhancementIntent(opts.objective)) return false
    return isSimpleOrPlaceholderAppContent(opts.beforeContent)
  }

  return false
}

export function resolveCalculatorBroadUiFallbackContent(
  path: string,
  objective: string | undefined
): string | null {
  if (!isCalculatorTemplateIntent(objective)) return null
  const norm = normalizeRepoPath(path) || path
  if (norm.endsWith('index.css') || norm.endsWith('app.css')) {
    return buildCalculatorIndexCss()
  }
  if (isMainAppEntryPath(norm)) {
    return buildCalculatorAppTsx()
  }
  return null
}
