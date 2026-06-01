/**
 * Verifies generated app code is a real implementation (not placeholder scaffold).
 */
import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'
import {
  isNotesImplementationValidationAllowed,
  resolveLockedTaskType,
} from '@/lib/agent/task-verification/task-type-lock'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import {
  containsPlaceholderScaffoldContent,
  PLACEHOLDER_OUTPUT_MESSAGE,
  userExplicitlyRequestedScaffold,
} from '@/lib/agent/scaffold-guard'

export { PLACEHOLDER_OUTPUT_MESSAGE }

export const IMPLEMENTATION_FAILURE_MESSAGE =
  'Could not generate a valid real implementation. No files were changed.'

export type AppBuildTaskKind =
  | 'calculator'
  | 'counter'
  | 'notes'
  | 'ui_polish'
  | 'generic_build'
  | 'none'

export type ImplementationIssueCode =
  | 'placeholder_scaffold'
  | 'todo_only'
  | 'fake_buttons'
  | 'static_shell'
  | 'accessibility'
  | 'architecture'
  | 'missing_state'
  | 'missing_handlers'
  | 'missing_notes_behavior'
  | 'missing_css_polish'
  | 'prompt_echo'
  | 'downgrade'

export interface ImplementationIssue {
  code: ImplementationIssueCode
  message: string
}

export function classifyAppBuildTask(objective: string | undefined): AppBuildTaskKind {
  const t = (objective ?? '').trim().toLowerCase()
  if (!t || userExplicitlyRequestedScaffold(objective)) return 'none'

  const locked = resolveLockedTaskType(objective)
  if (locked === 'calculator') return 'calculator'
  if (locked === 'notes') return 'notes'
  if (locked === 'counter') return 'counter'

  if (
    /\bcounter\b/.test(t) &&
    /\b(increment|decrement|reset|count|tally)\b/.test(t)
  ) {
    return 'counter'
  }
  if (
    /\bnotes\s+app\b/.test(t) ||
    (/\bnotes\b/.test(t) && /\b(add|delete|remove|list|input|todo)\b/.test(t))
  ) {
    return 'notes'
  }
  if (
    /\b(style|polish|css|theme|layout|modern|beautiful|redesign)\b/.test(t) &&
    !/\b(build|create|make)\s+a\s+(counter|notes|calculator)\b/.test(t)
  ) {
    return 'ui_polish'
  }
  if (isBroadUiRebuildIntent(objective)) return 'generic_build'
  return 'none'
}

export function isAppBuildingTask(objective: string | undefined): boolean {
  const kind = classifyAppBuildTask(objective)
  return (
    kind === 'generic_build' ||
    kind === 'counter' ||
    kind === 'notes' ||
    kind === 'calculator'
  )
}

export function scoreImplementationQuality(content: string): number {
  let score = 0
  if (/\buseState\b/.test(content)) score += 3
  if (/\buseReducer\b/.test(content)) score += 3
  if (/\bonClick\s*=\s*\{[^}]+\}/.test(content)) score += 2
  if (/\bonChange\s*=\s*\{[^}]+\}/.test(content)) score += 1
  if (/\bonSubmit\s*=\s*\{[^}]+\}/.test(content)) score += 1
  if (/\bclassName\s*=/.test(content)) score += 1
  if (/<button\b/i.test(content)) score += 1
  if (/<input\b/i.test(content)) score += 1
  if (/\.map\s*\(/.test(content)) score += 1
  if (containsPlaceholderScaffoldContent(content)) score -= 20
  if (hasTodoOnlyImplementation(content)) score -= 10
  return score
}

export function countInteractiveHandlers(content: string): number {
  const onClick = content.match(/\bonClick\s*=/gi)?.length ?? 0
  const onChange = content.match(/\bonChange\s*=/gi)?.length ?? 0
  const onSubmit = content.match(/\bonSubmit\s*=/gi)?.length ?? 0
  return onClick + onChange + onSubmit
}

export function hasTodoOnlyImplementation(content: string): boolean {
  const todoCount = (content.match(/\bTODO\b/gi) ?? []).length
  const stateHooks = (content.match(/\buseState\b|\buseReducer\b/g) ?? []).length
  const handlers = countInteractiveHandlers(content)
  return todoCount >= 2 && stateHooks === 0 && handlers === 0
}

export function hasFakeButtonsWithoutHandlers(content: string): boolean {
  const buttonBlocks = content.match(/<button[\s\S]*?<\/button>/gi) ?? []
  if (buttonBlocks.length === 0) return false

  let withoutRealHandler = 0
  for (const block of buttonBlocks) {
    const openTag = block.match(/<button\b[^>]*>/i)?.[0] ?? ''
    const disabled = /\bdisabled\b/i.test(openTag)
    const hasClick = /\bonClick\s*=\s*\{/.test(block)
    const emptyClick = /\bonClick\s*=\s*\{\s*\}/.test(block)
    const noopClick = /\bonClick\s*=\s*\{\s*\(\)\s*=>\s*\{\s*\}\s*\}/.test(block)
    if (disabled || !hasClick || emptyClick || noopClick) withoutRealHandler++
  }
  return withoutRealHandler > 0 && withoutRealHandler >= buttonBlocks.length
}

export function isMostlyStaticShell(content: string): boolean {
  const hasState = /\buseState\b|\buseReducer\b/.test(content)
  const handlers = countInteractiveHandlers(content)
  const buttons = content.match(/<button\b/gi)?.length ?? 0
  const headings = content.match(/<h[1-6]\b/gi)?.length ?? 0
  const paragraphs = content.match(/<p\b/gi)?.length ?? 0
  return !hasState && handlers === 0 && buttons === 0 && headings + paragraphs >= 2
}

export function isMostlyPromptCopied(content: string, objective: string): boolean {
  const words = objective
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 4)
    .slice(0, 10)
  if (words.length < 4) return false
  const lower = content.toLowerCase()
  const hits = words.filter((w) => lower.includes(w.toLowerCase())).length
  const ratio = hits / words.length
  return ratio >= 0.85 && !/\buseState\b/i.test(content) && countInteractiveHandlers(content) === 0
}

function verifyCounterImplementation(content: string, objective: string): ImplementationIssue[] {
  const issues: ImplementationIssue[] = []
  if (!/\buseState\b/.test(content) && !/\buseReducer\b/.test(content)) {
    issues.push({
      code: 'missing_state',
      message: 'Counter app requires useState (or useReducer) for count',
    })
  }
  if (countInteractiveHandlers(content) < 1) {
    issues.push({
      code: 'missing_handlers',
      message: 'Counter app requires button handlers wired to state',
    })
  }
  const hasMutation =
    /\bsetCount\b/.test(content) ||
    /\bset\w+\s*\(/.test(content) ||
    /count\s*[\+\-]=/.test(content) ||
    /[\+\-]\s*1/.test(content)
  if (/\bincrement\b/i.test(objective) && !hasMutation) {
    issues.push({
      code: 'missing_handlers',
      message: 'Counter task mentions increment but no increment handler found',
    })
  }
  return issues
}

function verifyNotesImplementation(content: string): ImplementationIssue[] {
  const issues: ImplementationIssue[] = []
  const hasNotesState =
    /\buseState\s*<[^>]*\[\]/.test(content) ||
    /\buseState\s*\(\s*\[\s*\]/.test(content) ||
    /\bnotes\b.*\buseState\b/i.test(content) ||
    /\buseState\b.*\bnotes\b/i.test(content)
  if (!hasNotesState) {
    issues.push({
      code: 'missing_state',
      message: 'Notes app requires state for a notes list',
    })
  }
  const hasListRender = /\.map\s*\(/.test(content) || /<ul[\s>]/.test(content)
  const hasAdd =
    /\baddNote\b|\bhandleAdd\b|setNotes\s*\(\s*(?:prev|\[)/i.test(content) ||
    /setNotes\s*\([^)]*\.\.\./.test(content)
  const hasDelete =
    /\bdeleteNote\b|\bhandleDelete\b|\bremoveNote\b|\.filter\s*\(/.test(content)
  if (!hasListRender) {
    issues.push({
      code: 'missing_notes_behavior',
      message: 'Notes app must render a list of notes',
    })
  }
  if (!hasAdd) {
    issues.push({
      code: 'missing_notes_behavior',
      message: 'Notes app requires an add-note handler',
    })
  }
  if (!hasDelete) {
    issues.push({
      code: 'missing_notes_behavior',
      message: 'Notes app requires delete/remove behavior',
    })
  }
  return issues
}

function verifyGenericBuild(content: string, objective: string): ImplementationIssue[] {
  const issues: ImplementationIssue[] = []
  const needsInteractivity =
    /\b(button|click|input|form|toggle|counter|notes|list|add|delete|increment)\b/i.test(
      objective
    )
  if (!needsInteractivity) return issues

  if (isMostlyStaticShell(content)) {
    issues.push({
      code: 'static_shell',
      message: 'Generated UI is static text only — no interactive implementation',
    })
  }
  if (hasFakeButtonsWithoutHandlers(content)) {
    issues.push({
      code: 'fake_buttons',
      message: 'Buttons exist but have no real onClick handlers',
    })
  }
  if (hasTodoOnlyImplementation(content)) {
    issues.push({ code: 'todo_only', message: 'Implementation is TODO comments only' })
  }
  if (isMostlyPromptCopied(content, objective)) {
    issues.push({
      code: 'prompt_echo',
      message: 'Output echoes the prompt without real behavior',
    })
  }
  if (hasAccessibilityGaps(content)) {
    issues.push({
      code: 'accessibility',
      message: 'Interactive controls are missing basic accessibility labels',
    })
  }
  if (isOverlyMonolithicApp(content, objective)) {
    issues.push({
      code: 'architecture',
      message: 'Generated App.tsx is too monolithic for this task',
    })
  }
  return issues
}

function hasAccessibilityGaps(content: string): boolean {
  const buttonBlocks = content.match(/<button[\s\S]*?<\/button>/gi) ?? []
  const unlabeledButton = buttonBlocks.some((b) => {
    const text = b.replace(/<[^>]+>/g, '').trim()
    const hasAria = /\baria-label\s*=/.test(b)
    return !text && !hasAria
  })
  const inputs = content.match(/<input\b[^>]*>/gi) ?? []
  const unlabeledInput = inputs.some(
    (i) =>
      !/\baria-label\s*=/.test(i) &&
      !/\bplaceholder\s*=/.test(i) &&
      !/\bid\s*=/.test(i)
  )
  return unlabeledButton || unlabeledInput
}

function isOverlyMonolithicApp(content: string, objective: string): boolean {
  if (!/\b(build|create|make|rebuild|from scratch)\b/i.test(objective)) return false
  const lineCount = content.split('\n').length
  const localHandlers = (content.match(/const\s+\w+\s*=\s*\([^)]*\)\s*=>/g) ?? []).length
  const helperFunctions = (content.match(/function\s+\w+\s*\(/g) ?? []).length
  return lineCount > 260 && localHandlers + helperFunctions >= 8 && !/components\//i.test(objective)
}

export function hasMeaningfulCssChange(before: string, after: string): boolean {
  const strip = (s: string) =>
    s
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' ')
      .trim()
  const b = strip(before)
  const a = strip(after)
  if (a === b) return false
  const ruleCount = (s: string) => (s.match(/\{[^}]*\}/g) ?? []).length
  return ruleCount(a) >= Math.max(2, Math.floor(ruleCount(b) * 0.5))
}

export function isImplementationDowngrade(
  before: string,
  after: string,
  objective: string
): boolean {
  if (userExplicitlyRequestedScaffold(objective)) return false
  if (!before.trim()) return false
  if (containsPlaceholderScaffoldContent(after) && !containsPlaceholderScaffoldContent(before)) {
    return true
  }
  const beforeScore = scoreImplementationQuality(before)
  const afterScore = scoreImplementationQuality(after)
  if (beforeScore >= 5 && afterScore < beforeScore * 0.55) return true
  const beforeHandlers = countInteractiveHandlers(before)
  const afterHandlers = countInteractiveHandlers(after)
  if (beforeHandlers >= 2 && afterHandlers < beforeHandlers) return true
  return false
}

export function verifyImplementationCompleteness(opts: {
  content: string
  before?: string
  objective: string
  path: string
  allowScaffold?: boolean
}): { ok: boolean; issues: ImplementationIssue[]; failureMessage?: string } {
  const { content, before = '', objective, path, allowScaffold } = opts
  if (allowScaffold || userExplicitlyRequestedScaffold(objective)) {
    return { ok: true, issues: [] }
  }

  const issues: ImplementationIssue[] = []

  if (containsPlaceholderScaffoldContent(content)) {
    issues.push({
      code: 'placeholder_scaffold',
      message: 'Placeholder scaffold text detected',
    })
  }
  if (hasTodoOnlyImplementation(content)) {
    issues.push({ code: 'todo_only', message: 'TODO-only implementation' })
  }
  if (hasFakeButtonsWithoutHandlers(content)) {
    issues.push({ code: 'fake_buttons', message: 'Fake buttons without behavior' })
  }

  const task = classifyAppBuildTask(objective)
  if (isReactFile(path)) {
    if (task === 'counter') issues.push(...verifyCounterImplementation(content, objective))
    else if (task === 'notes' && isNotesImplementationValidationAllowed(objective)) {
      issues.push(...verifyNotesImplementation(content))
    } else if (task === 'generic_build') issues.push(...verifyGenericBuild(content, objective))
    /* calculator: contract + DOM regression handled in calculator-ui-regression / task-verification */
  }

  if (path.endsWith('.css') && (task === 'ui_polish' || /\b(css|style|polish)\b/i.test(objective))) {
    if (!hasMeaningfulCssChange(before, content)) {
      issues.push({
        code: 'missing_css_polish',
        message: 'UI polish task requires meaningful CSS changes',
      })
    }
  }

  if (before.trim() && isImplementationDowngrade(before, content, objective)) {
    issues.push({
      code: 'downgrade',
      message: 'New output is lower quality than the existing working app',
    })
  }

  if (issues.length === 0) return { ok: true, issues: [] }

  const hasPlaceholder = issues.some((i) => i.code === 'placeholder_scaffold')
  return {
    ok: false,
    issues,
    failureMessage: hasPlaceholder ? PLACEHOLDER_OUTPUT_MESSAGE : IMPLEMENTATION_FAILURE_MESSAGE,
  }
}

export function formatImplementationIssues(issues: ImplementationIssue[]): string {
  return issues.map((i) => i.message).join('; ')
}
