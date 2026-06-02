/**
 * Effective routing for the *current* user ask (follow-up aware).
 * Separates "run started as greenfield" history from "current prompt is greenfield create".
 */

import {
  createFreshDomainRunContext,
  type DomainRunContext,
} from '@/lib/agent/app-intent'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { routingIntentObjective } from '@/lib/agent/routing-objective'

export { routingIntentObjective } from '@/lib/agent/routing-objective'

export function effectiveRoutingObjective(objective: string): string {
  return routingIntentObjective(objective)
}

/** True when the user's current ask (including follow-up slice) is a greenfield create. */
export function isEffectiveGreenfieldCreate(objective: string): boolean {
  return isGreenfieldCreatePrompt(effectiveRoutingObjective(objective))
}

/** Recompute domain routing from the latest objective (call after follow-ups). */
export function refreshDomainRunContext(
  objective: string,
  prev?: Pick<DomainRunContext, 'plannedCreates'>
): DomainRunContext {
  return createFreshDomainRunContext(objective, {
    plannedCreates: prev?.plannedCreates,
  })
}

/**
 * Full greenfield mandatory build pipeline (install + tsc + build) applies only while
 * the current ask is still a greenfield create — not during fix/enhancement follow-ups.
 */
export function shouldRunGreenfieldMandatoryPipeline(opts: {
  objective: string
  isErrorFix: boolean
  hadGreenfieldStart: boolean
}): boolean {
  if (opts.isErrorFix) return false
  if (!opts.hadGreenfieldStart) return false
  return isEffectiveGreenfieldCreate(opts.objective)
}

/**
 * Outcome checklist (DOM/layout/blueprint gates) — only for greenfield create or
 * explicit broad UI rebuild on the *current* ask. Fix follow-ups skip it.
 */
export function shouldEnforceFullOutcomeChecklist(opts: {
  objective: string
  domainCtx: DomainRunContext
}): boolean {
  const current = effectiveRoutingObjective(opts.objective)
  if (isGreenfieldCreatePrompt(current)) return true
  if (!isGreenfieldCreatePrompt(current) && opts.domainCtx.runStartedAsGreenfield) {
    return false
  }
  return opts.domainCtx.broadUiRebuild
}

/** Greenfield outcome gate uses current ask, not frozen run-start classification. */
export function shouldUseGreenfieldOutcomeGate(objective: string): boolean {
  return isEffectiveGreenfieldCreate(objective)
}
