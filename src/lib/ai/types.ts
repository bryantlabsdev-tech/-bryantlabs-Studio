import type { AssistantMode } from '@/types'

export interface ChatCompletionMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type AIProviderId =
  | 'ollama'
  | 'gemini'
  | 'openrouter'
  | 'groq'
  | 'anthropic'

export type AIRequestKind =
  | 'tool_loop'
  | 'full_regeneration'
  | 'plan'
  | 'patch'
  | 'parse_recovery'
  | 'broad_rebuild'
  | 'multi_file'
  | 'chat'
  | 'inline'
  | 'inline_completion'
  | 'general'

export interface StreamOptions {
  signal?: AbortSignal
  mode?: AssistantMode
  model?: string
  temperature?: number
  format?: 'json'
  numCtx?: number
  numPredict?: number
  /** Routing hint — which workload this completion serves */
  requestKind?: AIRequestKind
  /** Force cloud (Gemini / OpenRouter) when boost is enabled */
  forceCloud?: boolean
  /** Prefer a specific cloud provider for this request */
  preferredCloud?: 'gemini' | 'openrouter' | 'groq' | 'anthropic'
  /**
   * Greenfield/bundle generation: force this provider for the request.
   * Ignores agent UI provider override so cloud fallback order is honored.
   */
  resolvedProvider?: AIProviderId
  /** Force local Ollama even when boost would use cloud */
  forceLocal?: boolean
  /** Ignore settings provider and let router auto-select for this request */
  useAutoRouting?: boolean
  /** Repeated local model / validation failures in this run */
  localFailureCount?: number
  /** Broad UI rebuild / full regen context */
  broadRebuild?: boolean
  /** Plan or patch touches multiple files */
  multiFile?: boolean
  /** Malformed tool JSON recovery turn */
  parseRecovery?: boolean
  /** User approved sending full context despite token saver cap */
  approveFullContext?: boolean
  /** Agent retry turn — trim logs and resend failure summary only */
  isCloudRetry?: boolean
  /** Tighter cloud context + smaller output cap (rate-limit recovery) */
  lightweightCloud?: boolean
  /** Include preview DOM blocks in cloud prompts */
  needsDomVerification?: boolean
  /** Task text for micro-edit detection and context reason */
  cloudTask?: string
  /** Explicit target files for micro-edit / retry */
  cloudTargetFiles?: string[]
  /** When true, caller owns plan timeout (avoids nested completeChatForAgent_plan timers). */
  skipPlanningStageTimeout?: boolean
  /** Override plan timeout when skipPlanningStageTimeout is false. */
  planningTimeoutMs?: number
  onProviderResolved?: (info: AIProviderResolution) => void
  onCloudPromptEstimate?: (estimate: import('@/lib/ai/cloud-token-saver').CloudPromptEstimate) => void
}

export interface AIProviderResolution {
  providerId: AIProviderId
  cloudBoost: boolean
  model: string
  reasons: string[]
}

export interface AICompleteResult {
  text: string
  resolution: AIProviderResolution
}
