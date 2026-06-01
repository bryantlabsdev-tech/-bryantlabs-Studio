export type AssistantMode =
  | 'general'
  | 'ask-repo'
  | 'debug-error'
  | 'build-feature'
  | 'cursor-prompt'
  | 'supabase-sql'
  | 'ui-polish'
  | 'deployment'
  | 'app-store'
  | 'business-proposal'
  | 'refactor'
  | 'security'

export interface ProjectProfile {
  id: string
  name: string
  slug: string
  /** What kind of app this is (e.g. "Calculator App") — guides the agent */
  projectType: string
  /** Long-lived build goal for this project */
  currentGoal: string
  /** Agent editing constraints (one rule per entry) */
  buildRules: string[]
  purpose: string
  techStack: string
  currentStatus: string
  importantNotes: string
  commonCommands: string
  environmentNotes: string
  deploymentInfo: string
  knownBugs: string
  nextFeatures: string
  memoryNotes: string[]
  createdAt: number
  updatedAt: number
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  mode: AssistantMode
  projectId: string | null
  createdAt: number
}

export interface ChatSession {
  id: string
  projectId: string | null
  title: string
  messages: ChatMessage[]
  createdAt: number
  updatedAt: number
}

export interface SystemToolsSettings {
  nodePath?: string
  npmPath?: string
  npxPath?: string
}

export type SystemToolsStatus = 'ready' | 'partial' | 'missing'

export interface SystemToolsSnapshot {
  node: string | null
  npm: string | null
  npx: string | null
  status: SystemToolsStatus
  detectedAt: number
  sources?: { node: string; npm: string; npx: string }
  overrides?: { node: string; npm: string; npx: string }
}

/** Primary AI routing — local Ollama or cloud providers */
export type AIProviderPreference =
  | 'ollama'
  | 'gemini_boost'
  | 'openrouter'
  | 'groq'
  | 'anthropic'

export interface AppSettings {
  id: 'settings'
  /** Active model (user-selected from installed Ollama models) */
  model: string
  /** Used for coding-heavy modes (debug, SQL, refactor, etc.) */
  codingModel: string
  /** Used for general / business modes */
  generalModel: string
  temperature: number
  /** Local Ollama only — default http://localhost:11434 */
  ollamaBaseUrl: string
  /** Local Ollama vs hybrid Gemini for heavy agent tasks */
  aiProvider?: AIProviderPreference
  /** Gemini API key — stored locally in IndexedDB only */
  geminiApiKey?: string
  geminiModel?: string
  geminiTemperature?: number
  /** OpenRouter API key — stored locally in IndexedDB only */
  openrouterApiKey?: string
  openrouterModel?: string
  openrouterTemperature?: number
  /** Limit OpenRouter model picker to free-tier models */
  openrouterFreeModelsOnly?: boolean
  /** Groq API key — stored locally in IndexedDB only */
  groqApiKey?: string
  groqModel?: string
  groqTemperature?: number
  /** Anthropic API key — stored locally in IndexedDB only */
  anthropicApiKey?: string
  anthropicModel?: string
  anthropicCustomModelId?: string
  anthropicTemperature?: number
  anthropicAutoFallbackModel?: boolean
  /** Master kill switch for any cloud inference */
  cloudBoostDisabled?: boolean
  /**
   * Debug: skip all cloud providers; broad UI + heavy agent steps use Ollama only.
   * Temporary — verify greenfield pipeline without Gemini/cloud.
   */
  forceLocalGeneration?: boolean
  /**
   * When true, use only the selected provider/model for the run — no cloud/Ollama failover.
   */
  providerLockEnabled?: boolean
  /** Disable Cloud Token Saver (default: saver ON when unset) */
  cloudTokenSaverDisabled?: boolean
  /** One-hour approval for full cloud context above strict caps */
  cloudFullContextApprovedAt?: number | null
  /** Optional per-provider max prompt token overrides */
  cloudTokenCaps?: Partial<
    Record<
      'gemini' | 'openrouter' | 'groq' | 'anthropic',
      { default: number; withApproval: number }
    >
  >
  /** Timestamp when user consented to send repo context to Gemini */
  cloudContextConsentAt?: number | null
  /** Skip npm install / package registry commands during agent runs */
  offlineMode?: boolean
  /**
   * When true, BLAI may apply built-in calculator/counter templates after repeated failures.
   * Default false — normal runs use the model tool loop only.
   */
  useEmergencyTemplateFallback?: boolean
  /** Manual overrides for Node/npm/npx (synced to Electron on save) */
  systemTools?: SystemToolsSettings
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'settings',
  model: 'qwen2.5-coder:3b',
  codingModel: 'qwen2.5-coder:3b',
  generalModel: 'llama3.2:3b',
  temperature: 0.35,
  ollamaBaseUrl: 'http://localhost:11434',
  aiProvider: 'ollama',
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  geminiTemperature: 0.2,
  openrouterApiKey: '',
  openrouterModel: 'deepseek/deepseek-v4-flash:free',
  openrouterTemperature: 0.2,
  openrouterFreeModelsOnly: true,
  groqApiKey: '',
  groqModel: 'llama-3.3-70b-versatile',
  groqTemperature: 0.2,
  anthropicApiKey: '',
  anthropicModel: 'claude-sonnet-4-20250514',
  anthropicCustomModelId: '',
  anthropicTemperature: 0.2,
  anthropicAutoFallbackModel: true,
  cloudBoostDisabled: false,
  forceLocalGeneration: false,
  providerLockEnabled: false,
  cloudContextConsentAt: null,
  offlineMode: false,
  useEmergencyTemplateFallback: false,
}
