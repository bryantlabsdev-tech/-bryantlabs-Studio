/**
 * Guards against writing BLAI generic placeholder scaffold into user projects.
 */

export const MODEL_IMPLEMENTATION_FAILURE_MESSAGE =
  'Model could not generate valid implementation. No files were changed.'

/** When verifier detects placeholder/scaffold output. */
export const PLACEHOLDER_OUTPUT_MESSAGE =
  'Model produced placeholder output. No files were changed.'

export const PLACEHOLDER_SCAFFOLD_REJECTED_MESSAGE =
  'Rejected placeholder scaffold content — restore the previous file or retry with a narrower edit.'

/** Substrings that identify BLAI generic safe-scaffold output (not user-authored UI). */
export const PLACEHOLDER_SCAFFOLD_MARKERS = [
  'Safe scaffold',
  'replace with your implementation',
  'wire up from your prompt',
  'Placeholder —',
  'Placeholder -',
  'implement your UI here',
  'StateReady',
  'app-scaffold',
  'scaffold-placeholder',
  'scaffold-subtitle',
  'scaffold-section',
  'scaffold-state-label',
  'generic scaffold',
] as const

const EXPLICIT_SCAFFOLD_REQUEST_RE =
  /\b(?:create|build|generate|use|want)\s+(?:a\s+)?(?:blank|starter|placeholder|safe)\s+scaffold\b|\bscaffold\s+(?:only|starter|template|project)\b|\bplaceholder\s+scaffold\b/i

export function userExplicitlyRequestedScaffold(objective: string | undefined): boolean {
  const t = (objective ?? '').trim()
  if (!t) return false
  return EXPLICIT_SCAFFOLD_REQUEST_RE.test(t)
}

export function containsPlaceholderScaffoldContent(content: string): boolean {
  if (!content.trim()) return false
  const normalized = content.replace(/\s+/g, ' ').toLowerCase()
  return PLACEHOLDER_SCAFFOLD_MARKERS.some((marker) =>
    normalized.includes(marker.replace(/\s+/g, ' ').toLowerCase())
  )
}

export function shouldAllowGenericScaffoldFallback(
  objective: string | undefined,
  opts?: { allowGenericScaffold?: boolean }
): boolean {
  if (opts?.allowGenericScaffold === true) return true
  return userExplicitlyRequestedScaffold(objective)
}
