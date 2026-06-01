import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'

/** Default Composer placeholder — not a real user request. */
export const COMPOSER_TASK_PLACEHOLDER =
  'Describe a change — @src/App.tsx to target files'

const PLACEHOLDER_EXACT = new Set(
  [
    COMPOSER_TASK_PLACEHOLDER,
    'Describe a change for this repo',
    'Link a folder in Settings, then describe a change',
    'Describe a change',
    'Run Agent',
  ].map((s) => s.trim().toLowerCase())
)

const PLACEHOLDER_PREFIXES = [
  'describe a change',
  'link a folder',
  'explain and suggest improvements for',
].map((s) => s.toLowerCase())

export function normalizeUserPrompt(text: string | null | undefined): string {
  return (text ?? '').trim()
}

export function isSubstantiveUserPrompt(text: string | null | undefined): boolean {
  const trimmed = normalizeUserPrompt(text)
  if (!trimmed) return false
  const lower = trimmed.toLowerCase()
  if (PLACEHOLDER_EXACT.has(lower)) return false
  if (PLACEHOLDER_PREFIXES.some((p) => lower === p || lower.startsWith(`${p}…`))) {
    return false
  }
  return true
}

const DEV = import.meta.env.DEV

export function logPlannerSkipped(
  reason: 'empty' | 'placeholder' | 'guard',
  detail?: string
): void {
  if (!DEV) return
  console.debug('[planner] skipped', { reason, detail: detail?.slice(0, 120) })
}

export function logPlannerInvoked(task: string, source: string): void {
  if (!DEV) return
  console.debug('[planner] invoked', {
    source,
    taskPreview: task.slice(0, 120),
  })
}

/** True when the user is asking to create a new app (not a small edit). */
export function isGreenfieldAppTask(text: string | null | undefined): boolean {
  const t = normalizeUserPrompt(text)
  if (!t) return false
  if (isGreenfieldCreatePrompt(t)) return true
  return (
    /\b(build|create|make|scaffold)\s+(a\s+)?(new\s+)?(.{2,40}?\s+)?(app|application|project|site)\b/i.test(
      t
    ) ||
    /\bgreenfield\b/i.test(t)
  )
}
