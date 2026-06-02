import type { AgentPlan, AgentPatch } from '@/types/agent'
import type {
  RunTechnicalStatus,
  TaskOutcomeStatus,
  TaskRequirement,
  TaskVerificationResult,
  TaskVerifierProfileId,
} from '@/lib/agent/task-verification/types'
import type { RunGraphNode } from '@/types/run-graph'

export interface StructuredDiagnostic {
  id: string
  file?: string
  line?: number
  column?: number
  /** TypeScript error code when present (e.g. TS7006). */
  tsCode?: string
  severity: 'error' | 'warning'
  message: string
  source: 'dev-server' | 'terminal' | 'build' | 'runtime'
  likelyFix?: string
  raw: string
}

/** Autonomous run lifecycle (distinct from manual AgentPhase) */
export type AgentRunStatus =
  | 'idle'
  | 'planning'
  | 'reading_files'
  | 'editing'
  | 'applying'
  | 'installing'
  | 'starting_server'
  | 'running'
  | 'verifying'
  | 'fixing_errors'
  | 'retrying'
  | 'waiting_user'
  | 'preview_ready'
  | 'completed'
  | 'completed_partial'
  | 'verification_failed'
  | 'failed'
  | 'failed_needs_user'
  | 'failed_no_edits'
  | 'failed_no_full_content'
  | 'partial_applied'
  | 'cancelled'
  | 'paused'

export type ExecutionStepKind = 'plan' | 'edit' | 'command' | 'verify' | 'retry' | 'think'

export type ExecutionStepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

/** Engine approval modes (legacy aliases still accepted). */
export type RunApprovalMode =
  | 'auto_safe'
  | 'review_first'
  | 'full_auto'
  | 'step_by_step'
  | 'full_plan'

export type AgentProviderOverride =
  | 'settings_default'
  | 'auto'
  | 'ollama_local'
  | 'gemini_cloud_boost'
  | 'openrouter_cloud'
  | 'groq_cloud'
  | 'anthropic_cloud'

export type ResolvedAIProvider =
  | 'ollama'
  | 'gemini'
  | 'openrouter'
  | 'groq'
  | 'anthropic'

export interface AgentTask {
  id: string
  objective: string
  projectId: string
  sessionId: string
  createdAt: number
}

export interface AgentStep {
  id: string
  runId: string
  order: number
  kind: ExecutionStepKind
  title: string
  detail?: string
  status: ExecutionStepStatus
  startedAt?: number
  endedAt?: number
  /** Streamed thought / reasoning (compact) */
  thought?: string
  files?: string[]
  command?: string
  error?: string
}

export interface AgentCheckpoint {
  id: string
  runId: string
  sessionId: string
  label: string
  batchId?: string
  fileSnapshots: { path: string; content: string }[]
  createdAt: number
}

export interface RetryRecord {
  attempt: number
  reason: string
  diagnostics: StructuredDiagnostic[]
  rejectedFixSummary?: string
  at: number
}

export interface TaskMemory {
  successfulPatterns: string[]
  rejectedFixes: string[]
  architectureNotes: string[]
  userPreferences: string[]
  /** Per-run TypeScript repair attempts (strategy + error signature). */
  tsRepairLog?: string[]
  /** Set when full regeneration increased error count — no more regen this run. */
  regenerationProhibited?: boolean
}

/** Persisted across follow-up prompts within a project session. */
export type ProjectFileRole =
  | 'component'
  | 'style'
  | 'entry'
  | 'hook'
  | 'service'
  | 'context'
  | 'lib'
  | 'unknown'

/** Serializable constraint snapshot for cross-prompt enforcement. */
export interface PersistedConstraintSnapshot {
  allowedPaths: string[] | null
  forbiddenPaths: string[]
  kinds: string[]
  uiOnly: boolean
  cssOnly: boolean
  summary: string
}

export interface RunProjectState {
  productIntent: string
  appIntent: string
  changedFiles: string[]
  createdFiles: string[]
  lastDiagnostics: StructuredDiagnostic[]
  lastTaskStatus?: TaskOutcomeStatus
  lastVerification?: {
    taskStatus: TaskOutcomeStatus
    missingRequired: string[]
  }
  constraintSummary?: string
  /** Last effective routing slice (follow-up text). */
  lastRoutingObjective?: string
  /** Path → role from dependency graph / edits (edit targeting). */
  fileRoles?: Record<string, ProjectFileRole>
  persistedConstraints?: PersistedConstraintSnapshot
  updatedAt: number
}

export interface AgentRun {
  id: string
  taskId: string
  projectId: string
  sessionId: string
  objective: string
  status: AgentRunStatus
  approvalMode: RunApprovalMode
  attemptCount: number
  maxAttempts: number
  confidence: number
  uncertaintyThreshold: number
  relatedFiles: string[]
  commandsRun: string[]
  /** Canonical changed files list for the run (best-effort). */
  changedFiles?: string[]
  appliedEdits: string[]
  checkpoints: AgentCheckpoint[]
  retryHistory: RetryRecord[]
  taskMemory: TaskMemory
  reasoningSummary: string
  executionPlan: ExecutionPlanStep[]
  currentStepIndex: number
  streamLog: StreamEntry[]
  plan: AgentPlan | null
  patches: AgentPatch[]
  lastDiagnostics: StructuredDiagnostic[]
  terminalSnippet: string
  startedAt: number
  updatedAt: number
  completedAt?: number
  error?: string
  /** User must approve before next destructive-ish step */
  pendingApproval?: { stepId: string; message: string }
  /** Cursor-style completion summary card data */
  completionSummary?: AgentRunCompletionSummary
  /** Outcome requirements extracted from the user task */
  requirements?: TaskRequirement[]
  /** Patch/build/preview pipeline — not task success */
  technicalStatus?: RunTechnicalStatus
  /** Whether the requested outcome was verified */
  taskStatus?: TaskOutcomeStatus
  /** Last outcome verification snapshot */
  taskVerification?: TaskVerificationResult
  verifierProfileId?: TaskVerifierProfileId
  /** Monotonic timeline nodes for UI + recovery (Phase 3). */
  runGraph?: RunGraphNode[]
  /** Per-run provider override chosen in Agent bar. */
  selectedProviderOverride?: AgentProviderOverride
  /** Provider executing generation right now (updates on failover). */
  activeProvider?: ResolvedAIProvider
  /** Provider actually used for latest model call in this run. */
  resolvedProvider?: ResolvedAIProvider
  resolvedModel?: string
  /** Human-readable routing reason (why this provider was used). */
  routingReason?: string
  /** Live + final run summary for the Run Summary panel (derived from run state). */
  runSummary?: AgentRunSummary
  /** Cross-prompt project context (files, diagnostics, constraints). */
  projectState?: RunProjectState
}

/** High-level outcome shown in the Run Summary panel. */
export type RunOverallStatus =
  | 'success'
  | 'failed'
  | 'needs_ui_fix'
  | 'needs_user_help'
  | 'still_running'

export interface RunSummaryError {
  message: string
  file?: string
  line?: number
  column?: number
  tsCode?: string
}

export interface AgentRunSummary {
  overallStatus: RunOverallStatus
  updatedAt: number
  headline: string
  target: {
    projectPath: string | null
    provider: string | null
    model: string | null
    runBudget: string
  }
  filesCreated: string[]
  filesModified: string[]
  /** Paths referenced by remaining error diagnostics (may overlap created/modified). */
  filesWithErrors: string[]
  commandsExecuted: string[]
  buildStatus: {
    label: 'passed' | 'failed' | 'pending'
    passed: boolean | null
    finalCommand: string | null
  }
  errorsRemaining: RunSummaryError[]
  whatBlaiDid: string[]
  nextRecommendedAction: string
}

export type AgentRunCompletionStatus =
  | 'completed'
  | 'completed_with_warnings'
  | 'completed_partial'
  | 'verification_failed'
  | 'failed'
  | 'cancelled'

export interface AgentRunCompletionFile {
  path: string
  changedLines?: number | null
}

export interface AgentRunVerificationSummary {
  buildPassed: boolean
  diagnosticsClear: boolean
  warnings: number
  errorsRemaining: number
  devServerRunning: boolean
  previewUpdated: boolean
  /** Post-apply shadow DOM diff summary when baseline was captured. */
  shadowDomSummary?: string
  shadowLayoutChanged?: boolean
}

export interface AgentRunTaskCheckSummary {
  id: string
  label: string
  passed: boolean
  required: boolean
  detail?: string
}

export interface AgentRunTaskVerificationSummary {
  taskStatus: TaskOutcomeStatus
  checks: AgentRunTaskCheckSummary[]
  missingRequired: string[]
}

export interface AgentRunApprovalSummary {
  mode: RunApprovalMode
  patchesApproved: number
  patchesRejected: number
  patchesApplied: number
}

export interface AgentRunCompletionSummary {
  status: AgentRunCompletionStatus
  finishedAt: number
  whatChanged: string[]
  filesChanged: AgentRunCompletionFile[]
  commandsRun: string[]
  verification: AgentRunVerificationSummary
  taskVerification?: AgentRunTaskVerificationSummary
  approval?: AgentRunApprovalSummary
  suggestedActions: string[]
  commitMessage: string
  providerSummary?: {
    selectedProviderOverride?: AgentProviderOverride
    resolvedProvider?: ResolvedAIProvider
    resolvedModel?: string
    routingReason?: string
  }
  /** Plain text version for “Copy summary” */
  rawText: string
}

export interface ExecutionPlanStep {
  id: string
  order: number
  kind: 'edit' | 'command' | 'verify'
  title: string
  description: string
  files?: string[]
  command?: string
  status: ExecutionStepStatus
}

export interface StreamEntry {
  id: string
  ts: number
  type: 'thought' | 'action' | 'terminal' | 'edit' | 'retry' | 'status'
  message: string
}

export interface AgentResult {
  ok: boolean
  runId: string
  status: AgentRunStatus
  summary: string
  changedFiles: string[]
  commandsRun: string[]
  attempts: number
  confidence: number
  diagnosticsRemaining: number
}
