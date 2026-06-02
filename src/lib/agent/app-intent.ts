import { genericPack } from '@/lib/agent/domain-packs/generic-pack'
import type { DomainPack } from '@/lib/agent/domain-packs/types'
import { isEnhancementIntent } from '@/lib/agent/enhancement-intent'
import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'
import { buildGenericProductBlueprint } from '@/lib/agent/generic-product-blueprint'
import {
  isGreenfieldCreatePrompt,
  shouldEnableScaffoldMode,
} from '@/lib/agent/greenfield-detection'
import {
  createGreenfieldRunLock,
  routingIntentObjective,
} from '@/lib/agent/greenfield-run-state'
import { inferProductIntent } from '@/lib/agent/product-intent'
import { planGreenfieldApp } from '@/lib/agent/greenfield-planner'
import type { TaskVerifierProfileId } from '@/lib/agent/task-verification/types'

/**
 * All greenfield apps use a single generic intent — BLAI infers structure from the prompt.
 * @deprecated Specialized intents removed; kept for type compatibility.
 */
export type AppIntent = 'generic_react_app'

export interface AppTaskRouting {
  enhancementIntent: boolean
  broadUiRebuild: boolean
  broadUiDirectGeneration: boolean
  repairMode: 'iterativeEnhancement' | 'none'
}

export interface DomainRunContext {
  appIntent: AppIntent
  domainPackId: string
  profileId: TaskVerifierProfileId
  outcomeChecklistId: string
  productIntent: string
  scaffoldMode: boolean
  requiredClassNames: readonly string[]
  forbiddenClassNames: readonly string[]
  forbiddenComponentPaths: readonly string[]
  staleDomainStateCleared: boolean
  enhancementIntent: boolean
  broadUiRebuild: boolean
  broadUiDirectGeneration: boolean
  repairMode: AppTaskRouting['repairMode']
  runStartedAsGreenfield: boolean
  plannedCreates: string[]
}

export { isGreenfieldCreatePrompt, isGenericScaffoldPrompt } from '@/lib/agent/greenfield-detection'

/** Always generic — requirements come from dynamic blueprint, not app-type catalogs. */
export function detectAppIntent(_objective: string): AppIntent {
  return 'generic_react_app'
}

export function shouldUseGenericScaffoldMode(objective: string): boolean {
  return shouldEnableScaffoldMode(objective)
}

export function isFromScratchAppTask(objective: string | undefined): boolean {
  return isGreenfieldCreatePrompt(objective)
}

export function resolveAppTaskRouting(
  objective: string,
  opts?: { appIntent?: AppIntent; scaffoldMode?: boolean }
): AppTaskRouting {
  const scaffoldMode = opts?.scaffoldMode ?? shouldUseGenericScaffoldMode(objective)
  const enhancementIntent = isEnhancementIntent(objective)
  const fromScratch = isFromScratchAppTask(objective)
  const broadUiRebuild =
    (scaffoldMode || isBroadUiRebuildIntent(objective) || fromScratch) && !enhancementIntent
  return {
    enhancementIntent,
    broadUiRebuild,
    broadUiDirectGeneration: broadUiRebuild,
    repairMode: enhancementIntent ? 'iterativeEnhancement' : 'none',
  }
}

/** @deprecated Use resolveAppTaskRouting */
export function resolveCalculatorTaskRouting(
  objective: string,
  broadUiRebuildHint: boolean
): AppTaskRouting {
  const routing = resolveAppTaskRouting(objective)
  if (broadUiRebuildHint && !routing.enhancementIntent) {
    return { ...routing, broadUiRebuild: true, broadUiDirectGeneration: true }
  }
  return routing
}

/** @deprecated No calculator-specific routing */
export function isCalculatorAppIntent(_objective: string | undefined): boolean {
  return false
}

/** @deprecated No counter-specific routing */
export function isCounterAppIntent(_objective: string | undefined): boolean {
  return false
}

export function isGenericAppIntent(objective: string | undefined): boolean {
  return Boolean(objective?.trim())
}

function packForIntent(_intent: AppIntent): DomainPack {
  return genericPack
}

export function createFreshDomainRunContext(
  objective: string,
  opts?: { plannedCreates?: string[] }
): DomainRunContext {
  // Follow-up runs route by the follow-up text (current ask on an existing app),
  // not the original "build X" prompt the run continues.
  const routingObjective = routingIntentObjective(objective)
  const greenfieldLock = createGreenfieldRunLock(objective)
  const appIntent: AppIntent = 'generic_react_app'
  const productIntent = inferProductIntent(routingObjective)
  const scaffoldMode = shouldEnableScaffoldMode(routingObjective, appIntent)
  const pack = packForIntent(appIntent)
  const routing = resolveAppTaskRouting(routingObjective, { appIntent, scaffoldMode })
  const plan = scaffoldMode ? planGreenfieldApp(routingObjective) : null
  const blueprint =
    scaffoldMode ? buildGenericProductBlueprint(objective) : null

  return {
    appIntent,
    domainPackId: pack.id,
    profileId: pack.profileId as TaskVerifierProfileId,
    outcomeChecklistId: 'generic_app',
    productIntent,
    scaffoldMode,
    requiredClassNames: pack.requiredClassNames,
    forbiddenClassNames: pack.forbiddenClassNames,
    forbiddenComponentPaths: pack.forbiddenComponentPaths,
    staleDomainStateCleared: true,
    enhancementIntent: routing.enhancementIntent,
    broadUiRebuild: routing.broadUiRebuild,
    broadUiDirectGeneration: routing.broadUiDirectGeneration,
    repairMode: routing.repairMode,
    runStartedAsGreenfield: greenfieldLock.runStartedAsGreenfield,
    plannedCreates: opts?.plannedCreates ?? plan?.files ?? blueprint?.createPaths ?? [],
  }
}

export function formatDomainRoutingLogLine(ctx: DomainRunContext): string {
  return (
    `appIntent=${ctx.appIntent} domainPack=${ctx.domainPackId} ` +
    `profile=${ctx.profileId} outcomeChecklist=${ctx.outcomeChecklistId} ` +
    `productIntent=${ctx.productIntent} scaffoldMode=${ctx.scaffoldMode} ` +
    `broadUiDirectGeneration=${ctx.broadUiDirectGeneration} ` +
    `runStartedAsGreenfield=${ctx.runStartedAsGreenfield} ` +
    `staleDomainStateCleared=${ctx.staleDomainStateCleared}`
  )
}

export function formatEnhancementRoutingDiagnostic(opts: {
  enhancementIntent: boolean
  broadUiDirectGeneration: boolean
  repairMode: AppTaskRouting['repairMode']
}): string {
  return (
    `enhancementIntent=${opts.enhancementIntent} ` +
    `broadUiDirectGeneration=${opts.broadUiDirectGeneration} ` +
    `repairMode=${opts.repairMode}`
  )
}
