import type { PerformanceTier } from '@/lib/performance/tier'

/**
 * Fixed agent behavior — identical across Fast / Balanced / Deep execution modes.
 * Execution budget (steps, time, verify depth) is configured separately.
 */
export const AGENT_CONTEXT_TIER: PerformanceTier = 'balanced'

export const AGENT_PRE_EDIT_MAX_FILES = 6
export const AGENT_PRE_EDIT_EXCERPT_CHARS = 900
export const AGENT_RELATED_TRACE_LIMIT = 6
export const AGENT_MAX_RELATED_FILES = 12
export const AGENT_TOOL_NUM_PREDICT = 1536
