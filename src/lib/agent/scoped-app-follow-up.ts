import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { hasScopedEditRestriction } from '@/lib/agent/tool-loop/scope-files'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

/** User follow-up that edits only App.tsx (other files already on disk). */
export function isScopedAppShellFollowUp(
  objective: string,
  allowedEditFiles: string[]
): boolean {
  if (!hasScopedEditRestriction(objective) || allowedEditFiles.length === 0) {
    return false
  }
  const normalized = allowedEditFiles
    .map((p) => normalizeRepoPath(p))
    .filter((p): p is string => !!p)
  if (normalized.length === 1) return isMainAppEntryPath(normalized[0]!)
  return normalized.length > 0 && normalized.every((p) => isMainAppEntryPath(p))
}
