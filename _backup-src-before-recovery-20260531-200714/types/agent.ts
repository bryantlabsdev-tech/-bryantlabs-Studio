export type AgentPhase =
  | 'idle'
  | 'planning'
  | 'plan_ready'
  | 'generating_patches'
  | 'patches_ready'
  | 'applying'
  | 'applied'
  | 'error'

export type PatchAction = 'create' | 'update' | 'delete'
export type PatchKind =
  | 'ast'
  | 'find_replace'
  | 'line_range'
  | 'append'
  | 'prepend'
  | 'full_file'
  | 'create'
  | 'delete'

export type PatchEditStrategy = PatchKind

export type AstTargetKind =
  | 'import'
  | 'function'
  | 'jsx'
  | 'hook'
  | 'export'
  | 'type'
  | 'variable'
  | 'line_range'
  | 'unknown'

export interface PatchAstMeta {
  strategy: PatchEditStrategy
  targetKind?: AstTargetKind
  targetSymbol?: string
  editIntent?: string
  linesChanged: number
  linesTotal: number
  minimalEditScore: number
  nodesTouched: number
  parseValid: boolean
  requiresConfirmation?: boolean
}
export type RiskLevel = 'low' | 'medium' | 'high'

export type PatchSafetyLabel =
  | 'Unknown'
  | 'SAFE UI CHANGE'
  | 'SAFE TEXT CHANGE'
  | 'MODERATE LOGIC CHANGE'
  | 'HIGH-RISK STATE CHANGE'
  | 'HIGH-RISK REFACTOR'

export type LogicBasis = 'verified' | 'inferred' | 'mixed'

export interface PatchConfidence {
  score: number
  label: PatchSafetyLabel
  explanation: string
  reasons: string[]
  fileVerified: boolean
  logicBasis: LogicBasis
  verifiedAspects: string[]
  inferredAspects: string[]
  isUncertainFile: boolean
}

export interface AgentPlanStep {
  order: number
  title: string
  description: string
  files: string[]
}

export type PathConfidenceLabel = 'VERIFIED PATH' | 'INFERRED PATH' | 'NOT FOUND'

export interface AgentPlanFile {
  path: string
  reason: string
  risk: RiskLevel
  /** Explicit new file — not required to exist in index before apply */
  newFile?: boolean
  /** Grounded against repo index */
  pathConfidence?: PathConfidenceLabel
  pathId?: string
  /** Model-suggested path before resolution */
  originalPath?: string
}

/** Explicit planner file buckets (paths must be repo-relative). */
export interface PlanFileClassification {
  readExistingFiles: string[]
  editExistingFiles: string[]
  createNewFiles: string[]
}

export interface AgentPlan {
  summary: string
  steps: AgentPlanStep[]
  filesLikelyChanged: AgentPlanFile[]
  /** Classify every planned path — required for multi-file / greenfield plans. */
  fileClassification?: PlanFileClassification
  risks: string[]
  approvalQuestion: string
}

import type { EditRetryMode } from '@/lib/agent/jsx-edit-strategy'

export interface AgentPatch {
  id: string
  path: string
  action: PatchAction
  summary: string
  reason: string
  kind: PatchKind
  /** Tool-loop strategy that produced this patch (apply-time validation). */
  producedByStrategy?: EditRetryMode
  find?: string
  replace?: string
  content: string
  uncertain: boolean
  beforeContent: string | null
  validationNote?: string
  confidence?: PatchConfidence
  /** AST / surgical edit metadata */
  astMeta?: PatchAstMeta
  /** Unified diff lines for compact UI */
  diffLines?: { type: 'add' | 'remove' | 'context'; content: string }[]
}

export interface AgentMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: number
}

export interface AgentSession {
  id: string
  projectId: string
  title: string
  task: string
  phase: AgentPhase
  planApproved: boolean
  plan: AgentPlan | null
  patches: AgentPatch[]
  messages: AgentMessage[]
  suggestedCommands: string[]
  appliedAt: number | null
  lastBackupBatchId: string | null
  createdAt: number
  updatedAt: number
}

export interface AgentFileBackup {
  id?: number
  batchId: string
  sessionId: string
  path: string
  content: string
  createdAt: number
}

export interface PatchGenerationDebug {
  attempt: number
  rawResponse: string
  parsedPreview: string
  parserErrors: string[]
  validationErrors: string[]
  success: boolean
}
