export {
  getRepoIntelligence,
  scheduleRepoIntelligenceRefresh,
  touchFileIntel,
  incrementalReindexFiles,
} from '@/lib/agent/repo-intelligence/index-cache'
export { gatherSemanticEditContext } from '@/lib/agent/repo-intelligence/semantic-retrieval'
export type { SemanticEditContext } from '@/lib/agent/repo-intelligence/semantic-retrieval'
export { planSurgicalEdit } from '@/lib/agent/repo-intelligence/edit-planner'
export type { EditPlan } from '@/lib/agent/repo-intelligence/edit-planner'
export { AgentWorkingMemory } from '@/lib/agent/repo-intelligence/working-memory'
export {
  dedupeAndSortImports,
  normalizeImportsPostEdit,
  stripDuplicateReactImports,
} from '@/lib/agent/repo-intelligence/import-utils'
