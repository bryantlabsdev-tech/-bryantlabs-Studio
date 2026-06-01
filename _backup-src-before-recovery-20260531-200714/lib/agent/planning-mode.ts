import type { AgentPlan } from '@/types/agent'
import {
  isGreenfieldCreatePrompt,
  shouldEnableScaffoldMode,
} from '@/lib/agent/greenfield-detection'

export type PlanningMode = 'read_existing' | 'create_new'

const EXPLICIT_CREATE_PATTERNS = [
  /\bcreate\s+(?:a\s+)?new\s+file\b/i,
  /\bnew\s+file\b/i,
  /\badd\s+(?:a\s+)?new\s+(?:component|file|module)\b/i,
  /\bextract\s+(?:into|to)\s+(?:a\s+)?(?:new\s+)?(?:component|file)/i,
  /\bcomponentiz/i,
  /\bcomponentis/i,
  /\bsplit\s+into\s+(?:separate\s+)?(?:component\s+)?files\b/i,
  /\bseparate\s+(?:button|component|ui)\s+components?\b/i,
  /\b(?:button|component)s?\s+in\s+separate\s+files\b/i,
  /\bmultiple\s+(?:new\s+)?(?:component|file)/i,
]

const GREENFIELD_APP_PATTERNS = [
  /\b(?:build|create|start|scaffold)\s+(?:a\s+)?(?:production[- ]ready\s+)?(?:mobile[- ]first\s+)?\w[\w\s-]*\s+app\b/i,
  /\bfrom\s+scratch\b/i,
  /\bnew\s+folder\b/i,
  /\bproduction[- ]ready\s+app\b/i,
]

export interface InferPlanningModeOptions {
  scaffoldMode?: boolean
}

/**
 * Infer whether the planner should only touch existing files or may schedule creates.
 */
export function inferPlanningMode(
  task: string,
  plan?: AgentPlan,
  opts?: InferPlanningModeOptions
): PlanningMode {
  const t = task.trim()
  if (opts?.scaffoldMode || shouldEnableScaffoldMode(t)) {
    return 'create_new'
  }
  if (isGreenfieldCreatePrompt(t)) {
    return 'create_new'
  }
  if (GREENFIELD_APP_PATTERNS.some((re) => re.test(t))) {
    return 'create_new'
  }
  if (EXPLICIT_CREATE_PATTERNS.some((re) => re.test(t))) {
    return 'create_new'
  }

  const newFiles = plan?.filesLikelyChanged.filter((f) => f.newFile) ?? []
  if (newFiles.length > 0) return 'create_new'

  return 'read_existing'
}

export function buildPlanningModePromptNote(mode: PlanningMode): string {
  if (mode === 'create_new') {
    return `
PLANNING MODE: CREATE_NEW (use file classification arrays)
- read_existing_files: paths on disk you will only read (no edits)
- edit_existing_files: paths on disk you will modify
- create_new_files: paths that do NOT exist yet — intentional new components/modules
- Every planned path MUST appear in exactly one of the three arrays above.
- Also set newFile: true on filesLikelyChanged entries for create_new_files paths.
- Do NOT put non-existent paths in read_existing_files or edit_existing_files.
- Do NOT invent Button0.tsx / numbered placeholders — use meaningful names tied to the app (e.g. FuelEntryForm.tsx).`
  }

  return `
PLANNING MODE: READ_EXISTING
- read_existing_files / edit_existing_files: ONLY paths from VERIFIED PROJECT FILE MAP.
- create_new_files: [] unless the user explicitly asked for new files.
- Do NOT invent component files (Button0.tsx, Button1.tsx, etc.).`
}
