import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { containsPlaceholderScaffoldContent } from '@/lib/agent/scaffold-guard'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

/** Substrings that identify an unintegrated greenfield App.tsx shell. */
export const GREENFIELD_APP_PLACEHOLDER_MARKERS = [
  'app shell ready',
  'extend with your features',
  'generated under projects/',
  'app-scaffold',
  'scaffold-placeholder',
] as const

const GENERIC_PLACEHOLDER_APP_RE =
  /vite\s*\+\s*react|edit\s+src\/app\.tsx\s+to\s+get\s+started/i

function normalizeForMarkerScan(content: string): string {
  return content.replace(/\s+/g, ' ').toLowerCase()
}

/** True when App.tsx is a starter/placeholder shell, not a wired dashboard. */
export function isGreenfieldAppPlaceholderShell(content: string): boolean {
  const t = content.trim()
  if (!t) return true
  if (containsPlaceholderScaffoldContent(t)) return true
  if (GENERIC_PLACEHOLDER_APP_RE.test(t)) return true
  const normalized = normalizeForMarkerScan(t)
  return GREENFIELD_APP_PLACEHOLDER_MARKERS.some((marker) =>
    normalized.includes(marker.replace(/\s+/g, ' ').toLowerCase())
  )
}

/** Multi-file greenfield apps with components require a wired App entry. */
export function requiresGreenfieldAppIntegration(plannedPaths: string[]): boolean {
  const normalized = plannedPaths
    .map((p) => normalizeRepoPath(p))
    .filter((p): p is string => !!p)
  const hasApp = normalized.some((p) => isMainAppEntryPath(p))
  const componentCount = normalized.filter((p) =>
    /\/components\/[^/]+\.tsx$/i.test(p)
  ).length
  return hasApp && componentCount >= 1
}

export function resolveGreenfieldAppEntryPath(plannedPaths: string[]): string | null {
  for (const p of plannedPaths) {
    const norm = normalizeRepoPath(p)
    if (norm && isMainAppEntryPath(norm)) return norm
  }
  return null
}
