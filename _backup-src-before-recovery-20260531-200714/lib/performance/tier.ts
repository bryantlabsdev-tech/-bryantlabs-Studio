import type { AssistantMode } from '@/types'
import type { AppSettings } from '@/types'

export type PerformanceTier = 'fast' | 'balanced' | 'deep'

export type SmartResponseMode =
  | 'quick-answer'
  | 'deep-analysis'
  | 'fix-error'
  | 'generate-patch'
  | 'explain-file'
  | 'refactor-safe'

export interface TierConfig {
  tier: PerformanceTier
  label: string
  /** Ollama num_ctx */
  numCtx: number
  maxRepoContextChars: number
  maxSearchHits: number
  maxSeedPaths: number
  maxExpandedPaths: number
  maxSnippetPaths: number
  maxSnippetCharsPerFile: number
  maxPriorityPaths: number
  maxWorkspaceContextChars: number
  includeSemanticGraph: boolean
  buildRepoGraphOnIndex: boolean
  autoSymbolIndex: boolean
  workspaceDebounceMs: number
  agentMaxAttempts: number
  temperatureCoding: number
  temperatureGeneral: number
  defaultCodingModel: string
  defaultGeneralModel: string
}

const TIER_CONFIGS: Record<PerformanceTier, TierConfig> = {
  fast: {
    tier: 'fast',
    label: 'Fast',
    numCtx: 2048,
    maxRepoContextChars: 6000,
    maxSearchHits: 4,
    maxSeedPaths: 4,
    maxExpandedPaths: 6,
    maxSnippetPaths: 3,
    maxSnippetCharsPerFile: 350,
    maxPriorityPaths: 4,
    maxWorkspaceContextChars: 1200,
    includeSemanticGraph: false,
    buildRepoGraphOnIndex: false,
    autoSymbolIndex: false,
    workspaceDebounceMs: 1200,
    agentMaxAttempts: 2,
    temperatureCoding: 0.15,
    temperatureGeneral: 0.25,
    defaultCodingModel: 'qwen2.5-coder:3b',
    defaultGeneralModel: 'llama3.2:3b',
  },
  balanced: {
    tier: 'balanced',
    label: 'Balanced',
    numCtx: 4096,
    maxRepoContextChars: 12000,
    maxSearchHits: 6,
    maxSeedPaths: 6,
    maxExpandedPaths: 12,
    maxSnippetPaths: 5,
    maxSnippetCharsPerFile: 500,
    maxPriorityPaths: 8,
    maxWorkspaceContextChars: 3500,
    includeSemanticGraph: true,
    buildRepoGraphOnIndex: true,
    autoSymbolIndex: false,
    workspaceDebounceMs: 800,
    agentMaxAttempts: 3,
    temperatureCoding: 0.2,
    temperatureGeneral: 0.4,
    defaultCodingModel: 'qwen2.5-coder:3b',
    defaultGeneralModel: 'llama3.2:3b',
  },
  deep: {
    tier: 'deep',
    label: 'Deep',
    numCtx: 8192,
    maxRepoContextChars: 18000,
    maxSearchHits: 8,
    maxSeedPaths: 10,
    maxExpandedPaths: 20,
    maxSnippetPaths: 8,
    maxSnippetCharsPerFile: 600,
    maxPriorityPaths: 12,
    maxWorkspaceContextChars: 6000,
    includeSemanticGraph: true,
    buildRepoGraphOnIndex: true,
    autoSymbolIndex: true,
    workspaceDebounceMs: 600,
    agentMaxAttempts: 5,
    temperatureCoding: 0.15,
    temperatureGeneral: 0.5,
    defaultCodingModel: 'qwen2.5-coder:7b',
    defaultGeneralModel: 'llama3.2:3b',
  },
}

export const MODEL_PRESETS = {
  fast: { coding: 'llama3.2:3b', general: 'llama3.2:3b', deep: 'qwen2.5-coder:3b' },
  coding: { coding: 'qwen2.5-coder:3b', general: 'llama3.2:3b', deep: 'qwen2.5-coder:7b' },
  deep: { coding: 'qwen2.5-coder:7b', general: 'llama3.2:3b', deep: 'qwen2.5-coder:7b' },
} as const

const RESPONSE_MODE_MAP: Record<
  SmartResponseMode,
  { assistantMode: AssistantMode; tier?: PerformanceTier; traceDepth: 'minimal' | 'normal' | 'full' }
> = {
  'quick-answer': { assistantMode: 'general', tier: 'fast', traceDepth: 'minimal' },
  'deep-analysis': { assistantMode: 'ask-repo', tier: 'deep', traceDepth: 'full' },
  'fix-error': { assistantMode: 'debug-error', tier: 'fast', traceDepth: 'minimal' },
  'generate-patch': { assistantMode: 'build-feature', tier: 'balanced', traceDepth: 'normal' },
  'explain-file': { assistantMode: 'ask-repo', tier: 'fast', traceDepth: 'minimal' },
  'refactor-safe': { assistantMode: 'refactor', tier: 'balanced', traceDepth: 'normal' },
}

export function getTierConfig(tier: PerformanceTier = 'fast'): TierConfig {
  return TIER_CONFIGS[tier]
}

export function getResponseModeConfig(mode: SmartResponseMode) {
  return RESPONSE_MODE_MAP[mode]
}

export function resolveModelForTier(
  settings: AppSettings,
  tier: PerformanceTier,
  installed: string[],
  preferCoding: boolean
): string {
  const cfg = getTierConfig(tier)
  const prefer = preferCoding ? cfg.defaultCodingModel : cfg.defaultGeneralModel
  const fallbacks = [
    prefer,
    settings.codingModel,
    settings.model,
    'qwen2.5-coder:3b',
    'llama3.2:3b',
  ]
  for (const name of fallbacks) {
    if (installed.includes(name)) return name
  }
  return installed[0] ?? prefer
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

const TIER_STORAGE_KEY = 'bl-performance-tier'

export function loadPerformanceTier(): PerformanceTier {
  try {
    const t = localStorage.getItem(TIER_STORAGE_KEY)
    if (t === 'balanced' || t === 'deep' || t === 'fast') return t
  } catch {
    /* ignore */
  }
  return 'balanced'
}

export interface AgentModeOption {
  id: PerformanceTier
  icon: string
  label: string
  runLabel: string
  hint: string
  bullets: string[]
}

/** Agent execution budget presets — same reasoning; different time/step limits. */
export const AGENT_MODE_OPTIONS: AgentModeOption[] = [
  {
    id: 'fast',
    icon: '⚡',
    label: 'Fast',
    runLabel: 'Fast run',
    hint: 'Shorter budget · lighter verify',
    bullets: [
      'Same planning and reasoning',
      'Shorter execution budget',
      'Fewer repair attempts',
      'Lighter verification',
    ],
  },
  {
    id: 'balanced',
    icon: '⚖',
    label: 'Balanced',
    runLabel: 'Standard run',
    hint: 'Default execution budget',
    bullets: [
      'Same planning and reasoning',
      'Normal execution budget',
      'Standard verification',
    ],
  },
  {
    id: 'deep',
    icon: '🧠',
    label: 'Deep',
    runLabel: 'Extended run',
    hint: 'Longer budget · more verify time',
    bullets: [
      'Same planning and reasoning',
      'Larger execution budget',
      'More repair attempts',
      'More verification time',
    ],
  },
]

export function getAgentModeOption(tier: PerformanceTier): AgentModeOption {
  return AGENT_MODE_OPTIONS.find((o) => o.id === tier) ?? AGENT_MODE_OPTIONS[1]
}

export function savePerformanceTier(tier: PerformanceTier) {
  try {
    localStorage.setItem(TIER_STORAGE_KEY, tier)
  } catch {
    /* ignore */
  }
}
