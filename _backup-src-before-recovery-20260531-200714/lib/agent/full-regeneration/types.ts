import type { AppSettings } from '@/types'
import type { AgentPatch } from '@/types/agent'
import type { PatchValidationDetail } from '@/lib/agent/patch-validate'
import type { OfficialTsxParseResult } from '@/lib/agent/tsx-official-parse'

export const FULL_REGEN_IMPLEMENTATION_CONTRACT = `Return a complete working implementation with real React state, event handlers, and styling.
Placeholder/scaffold/TODO-only/fake-button UI is forbidden.
If you cannot implement the requested behavior, return ONLY JSON: {"failure":true,"reason":"..."} — never fake UI.`

export const FULL_REGEN_JSON_CONTRACT = `Return ONLY valid JSON (no markdown, no prose, no code fences):
{
  "path": "src/App.tsx",
  "fullContent": "...complete valid TSX file...",
  "summary": "short description"
}
Or on failure: {"failure": true, "reason": "why implementation is not possible"}`

export const FULL_REGEN_FAILURE_MESSAGE =
  'Full regeneration failed because model output could not be made valid TSX.'

/** @deprecated Generic scaffold fallback disabled for autonomous runs — use scaffold-guard message */
export const MODEL_IMPLEMENTATION_FAILURE_MESSAGE =
  'Model could not generate valid implementation. No files were changed.'

export const FULL_REGEN_NO_OP_MESSAGE = 'No meaningful file change'

export const GENERIC_SCAFFOLD_MESSAGE =
  'Generated a safe scaffold because the model failed to produce valid full app code.'

export const MAX_COMPILE_LOOP_REPAIRS = 2

export interface FullRegenModelPayload {
  path?: string
  fullContent?: string
  summary?: string
}

export type FullRegenParseMode = 'json' | 'plain_tsx' | 'extracted'

export interface SanitizeExtractResult {
  content: string
  steps: string[]
}

export interface RepairPassResult {
  content: string
  repairs: string[]
}

export interface FullRegenValidationResult {
  ok: boolean
  official: OfficialTsxParseResult
}

export interface FullRegenerationPipelineResult {
  ok: boolean
  fullContent: string | null
  summary: string
  parseMode: FullRegenParseMode | null
  sanitizeSteps: string[]
  repairs: string[]
  repairAttempts: number
  usedGenericScaffold: boolean
  validation: FullRegenValidationResult | null
  noOp: boolean
  failureMessage?: string
}

export interface RunFullRegenerationPipelineOpts {
  path: string
  objective: string
  before: string
  settings?: AppSettings
  /** Raw model output — skips initial generation when set (tests). */
  rawModelOutput?: string
  /** Inject chat for compile-loop repair (tests). */
  repairChat?: (
    invalidCode: string,
    diagnostic: string,
    attempt: number
  ) => Promise<string | null>
  /**
   * When true, allow generic placeholder scaffold on validation failure.
   * Default false — only set when user explicitly requests a scaffold.
   */
  allowGenericScaffold?: boolean
  /** @deprecated Use allowGenericScaffold. When true, blocks scaffold fallback. */
  skipGenericScaffold?: boolean
  /** Force chunked CSS section regeneration (tests). */
  forceChunkedCss?: boolean
  /** Inject per-section CSS generation (tests). */
  cssSectionChat?: (sectionLabel: string, before: string) => Promise<string | null>
  /** Extra system guidance appended on recovery retries. */
  regenerationHint?: string
  /** Prefer a cloud provider for this generation attempt. */
  preferredCloud?: 'gemini' | 'openrouter' | 'groq'
}

export interface ApplyFullRegenerationResult {
  ok: boolean
  patch?: AgentPatch
  validationDetails?: PatchValidationDetail[]
  pipeline: FullRegenerationPipelineResult
  output: string
}
