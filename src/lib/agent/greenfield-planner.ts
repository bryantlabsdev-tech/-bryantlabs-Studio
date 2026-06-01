import {
  inferDynamicAppBlueprint,
  formatDynamicBlueprintLog,
  formatDynamicHeuristicPlannerLogFromBlueprint,
  formatPlannerDiagnosticsFromBlueprint,
  type DynamicAppBlueprint,
} from '@/lib/agent/dynamic-app-blueprint'
import { validatePlannerFileCount } from '@/lib/agent/dynamic-heuristic-planner'

export interface GreenfieldAppPlan {
  purpose: string
  displayName: string
  screens: string[]
  components: string[]
  utilities: string[]
  storage: DynamicAppBlueprint['storage']
  apiNeeds: string[]
  files: string[]
  verificationCheckIds: string[]
  blueprint: DynamicAppBlueprint
}

export class GreenfieldPlannerValidationError extends Error {
  constructor(
    message: string,
    readonly blueprint: DynamicAppBlueprint
  ) {
    super(message)
    this.name = 'GreenfieldPlannerValidationError'
  }
}

function inferApiNeeds(objective: string): string[] {
  const needs: string[] = []
  const t = objective.toLowerCase()
  if (/\b(?:rest|api|graphql|fetch|axios)\b/.test(t)) needs.push('http_client')
  if (/\b(?:auth|login|signup|session)\b/.test(t)) needs.push('auth')
  if (/\b(?:database|postgres|firebase|supabase)\b/.test(t)) needs.push('backend_database')
  if (/\b(?:websocket|realtime|live)\b/.test(t)) needs.push('realtime')
  return needs
}

function blueprintToPlan(blueprint: DynamicAppBlueprint, objective: string): GreenfieldAppPlan {
  const components = blueprint.files
    .filter((f) => f.role === 'component')
    .map((f) => f.path)
  const utilities = blueprint.files
    .filter((f) => f.role === 'lib')
    .map((f) => f.path)

  return {
    purpose: blueprint.purpose,
    displayName: blueprint.displayName,
    screens: blueprint.screens,
    components,
    utilities,
    storage: blueprint.storage,
    apiNeeds: inferApiNeeds(objective),
    files: blueprint.allPaths,
    verificationCheckIds: blueprint.verificationChecks.map((c) => c.id),
    blueprint,
  }
}

/**
 * Dynamic greenfield planner — infers structure from the user prompt only.
 * No app-type catalog (gas, CRM, calculator, etc.).
 */
export function planGreenfieldApp(
  objective: string,
  opts?: { existingPaths?: Set<string> }
): GreenfieldAppPlan {
  const blueprint = inferDynamicAppBlueprint(objective, opts)
  return blueprintToPlan(blueprint, objective)
}

/**
 * Plan + validate file count before generation. Throws if validation cannot be satisfied.
 */
export function planGreenfieldAppValidated(
  objective: string,
  opts?: { existingPaths?: Set<string>; onLog?: (line: string) => void }
): GreenfieldAppPlan {
  const blueprint = inferDynamicAppBlueprint(objective, {
    existingPaths: opts?.existingPaths,
  })
  const validation = validatePlannerFileCount(
    blueprint.allPaths.length,
    blueprint.recommendedFileCount
  )

  opts?.onLog?.(formatDynamicHeuristicPlannerLogFromBlueprint(blueprint))
  opts?.onLog?.(formatDynamicBlueprintLog(blueprint))
  opts?.onLog?.(formatPlannerDiagnosticsFromBlueprint(blueprint))

  if (!blueprint.plannerValidationPassed || !validation.ok) {
    throw new GreenfieldPlannerValidationError(
      `Planner file count ${blueprint.allPaths.length} exceeds recommended ${blueprint.recommendedFileCount} (max ${validation.maxAllowed})`,
      blueprint
    )
  }

  return blueprintToPlan(blueprint, objective)
}

export function formatGreenfieldPlanLog(plan: GreenfieldAppPlan): string {
  return (
    `[greenfield-planner] purpose="${plan.displayName}" screens=${plan.screens.length} ` +
    `components=${plan.components.length} utilities=${plan.utilities.length} ` +
    `storage=${plan.storage} apiNeeds=${plan.apiNeeds.join(',') || 'none'} ` +
    `files=${plan.files.length} checks=${plan.verificationCheckIds.length} ` +
    `complexity=${plan.blueprint.estimatedComplexity} complexityScore=${plan.blueprint.complexityScore} ` +
    `recommendedFileCount=${plan.blueprint.recommendedFileCount} plannerValidationPassed=${plan.blueprint.plannerValidationPassed}`
  )
}

/** Dynamic heuristic plan with standard observability logs. */
export function planGreenfieldAppHeuristic(
  objective: string,
  opts?: { existingPaths?: Set<string>; onLog?: (line: string) => void }
): GreenfieldAppPlan {
  return planGreenfieldAppValidated(objective, opts)
}

export function formatGreenfieldPlannerBlock(plan: GreenfieldAppPlan): string {
  const lines = [
    '## GREENFIELD PLAN (dynamic)',
    `Purpose: ${plan.purpose}`,
    `Screens: ${plan.screens.join(', ')}`,
    `Files (${plan.files.length}, recommended ≤${plan.blueprint.recommendedFileCount}): ${plan.files.join(', ')}`,
    `Components: ${plan.components.join(', ') || '(inline in App)'}`,
    `Storage: ${plan.storage}`,
    `API: ${plan.apiNeeds.join(', ') || 'none'}`,
    `Verification: ${plan.verificationCheckIds.join(', ')}`,
    formatDynamicBlueprintLog(plan.blueprint),
    formatPlannerDiagnosticsFromBlueprint(plan.blueprint),
  ]
  return lines.join('\n')
}
