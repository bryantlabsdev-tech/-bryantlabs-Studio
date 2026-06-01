export {
  isHallucinatedNumberedComponentPath,
  validatePlannerFileReferences,
  formatPlanValidationRetryNote,
  buildPlanClassificationDiagnostics,
  normalizePlanWithClassification,
  getPlanCreatePaths,
  parseClassificationFromPayload,
} from '@/lib/agent/plan-classification'

export type { PlanFileValidationResult } from '@/lib/agent/plan-classification'
