import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

/** Runtime verifier profiles; domain packs may add app-specific profiles. */
export type TaskVerifierProfileId =
  | 'generic_react_ui'
  | 'generic_react_state'
  | 'generic_layout'
  | 'calculator_upgrade'
  | 'counter_basic'
  | 'generic'

export type TaskRequirementType = 'code' | 'css' | 'dom' | 'behavior'

export interface TaskRequirement {
  id: string
  label: string
  type: TaskRequirementType
  required: boolean
  /** Profile-specific verifier key (resolved in task-verification/index). */
  verifier?: string
}

export interface TaskRequirementCheck {
  id: string
  label: string
  required: boolean
  passed: boolean
  detail?: string
  /** Layout metrics could not be collected (not a product UI failure). */
  verifierError?: boolean
}

/** Technical pipeline success — patch/build/preview only. */
export interface RunTechnicalStatus {
  patchesApplied: boolean
  buildPassed: boolean
  previewRunning: boolean
  diagnosticsClear: boolean
}

/** Whether the user’s requested outcome was achieved. */
export type TaskOutcomeStatus =
  | 'requirements_met'
  | 'partially_met'
  | 'failed_verification'
  | 'needs_ui_fix'
  | 'verifier_error'
  | 'partial_pass_static_verification'
  | 'not_applicable'

export interface TaskVerificationResult {
  profileId: TaskVerifierProfileId
  taskStatus: TaskOutcomeStatus
  checks: TaskRequirementCheck[]
  missingRequired: string[]
  technical: RunTechnicalStatus
  previewDomSkipped?: boolean
  previewDomNote?: string
}

export interface TaskVerificationContext {
  objective: string
  projectId: string
  changedFiles: string[]
  fileContents: Record<string, string>
  technical: RunTechnicalStatus
  requirements: TaskRequirement[]
  profileId?: TaskVerifierProfileId
  /** Optional pre-fetched DOM snapshot for deterministic verification/testing. */
  previewDom?: PreviewDomSnapshot | null
}
