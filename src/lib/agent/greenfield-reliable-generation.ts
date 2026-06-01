import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import {
  supportsExpenseTrackerCanonicalProfile,
  isGreenfieldPlatformOwnedPath,
  listCanonicalFilesToApply,
} from '@/lib/agent/greenfield-canonical-files'
import { listComponentStubPaths } from '@/lib/agent/greenfield-component-stubs'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export const GREENFIELD_RELIABLE_BASELINE_FAILED = 'greenfield_reliable_baseline_failed'
export const GREENFIELD_RELIABLE_BUILD_FAILED = 'greenfield_reliable_build_failed'
export const GREENFIELD_UI_ENHANCEMENT_BROKE_TSC = 'greenfield_ui_enhancement_broke_tsc'

export function supportsReliableExpenseTrackerGeneration(
  objective: string,
  plannedPaths: string[]
): boolean {
  return supportsExpenseTrackerCanonicalProfile(objective, plannedPaths)
}

export function isUiEnhancementPath(path: string): boolean {
  const norm = (normalizeRepoPath(path) || path).toLowerCase()
  if (isGreenfieldPlatformOwnedPath(path)) return false
  return (
    norm.endsWith('src/index.css') ||
    (norm.includes('src/components/') && norm.endsWith('.tsx'))
  )
}

export function listUiEnhancementPaths(paths: string[]): string[] {
  return paths.filter(isUiEnhancementPath)
}

/** Paths written deterministically during reliable baseline (no LLM). */
export function listReliablePlatformBaselinePaths(
  plannedPaths: string[],
  objective: string
): string[] {
  if (!supportsReliableExpenseTrackerGeneration(objective, plannedPaths)) {
    return []
  }
  const css = plannedPaths.filter((p) =>
    (normalizeRepoPath(p) || p).toLowerCase().endsWith('src/index.css')
  )
  const app = plannedPaths.filter((p) => isMainAppEntryPath(p))
  const unique = new Set<string>()
  for (const p of [
    ...listCanonicalFilesToApply(plannedPaths, objective),
    ...listComponentStubPaths(plannedPaths, objective),
    ...css,
    ...app,
  ]) {
    unique.add(normalizeRepoPath(p) || p)
  }
  return [...unique]
}

export function reliablePlannedPathsFullyApplied(
  plannedPaths: string[],
  appliedPaths: string[]
): boolean {
  const applied = new Set(
    appliedPaths.map((p) => normalizeRepoPath(p) || p).filter(Boolean)
  )
  return plannedPaths.every((p) => applied.has(normalizeRepoPath(p) || p))
}

export function buildUiEnhancementPromptBlock(
  path: string,
  currentContent: string
): string {
  const preview = currentContent.trim().slice(0, 1200)
  return [
    'UI ENHANCEMENT ONLY (compile-safe baseline already applied):',
    '- Improve layout, spacing, typography, and dark-theme styling only.',
    '- Keep the same exported default component and the same props interface (names, types, arity).',
    '- Do NOT rename props, entity types, or imports from ../types or ../lib/*.',
    '- Do NOT add npm packages beyond react, react-dom, lucide-react.',
    '- Do NOT change App.tsx, api.ts, auth.ts, csv.ts, storage.ts, or types/index.ts.',
    `- Target file: ${path}`,
    'Current compile-safe source (preserve contracts):',
    '---',
    preview,
    preview.length < currentContent.trim().length ? '\n/* … truncated … */' : '',
    '---',
  ].join('\n')
}

export function buildMinimalIndexCssStub(): string {
  return `:root {
  color-scheme: dark;
  font-family: system-ui, sans-serif;
  --bg: #0f1419;
  --surface: #1a2332;
  --text: #e8eef5;
  --accent: #3b82f6;
}

body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
}

.app-layout {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.app-header {
  padding: 1rem 1.25rem;
  background: var(--surface);
}

.app-main {
  flex: 1;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

button {
  cursor: pointer;
}

input,
select,
textarea {
  background: var(--surface);
  color: var(--text);
  border: 1px solid #2d3a4d;
  border-radius: 6px;
  padding: 0.5rem;
}
`
}
