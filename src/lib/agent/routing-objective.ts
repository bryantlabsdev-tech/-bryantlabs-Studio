/**
 * Leaf module for objective/routing-text normalization.
 *
 * Kept dependency-free on purpose: both `greenfield-detection` and
 * `greenfield-run-state` (and the intent classifiers) consume these helpers, so
 * housing them here avoids a circular import between detection and run-state.
 */

/** Injected blocks must not affect enhancement / broad-UI routing. */
const ROUTING_INTENT_MARKERS = [
  '\n\n## AGENT RUN CONTEXT',
  '\n\nGENERIC APP BUILDER MODE',
  '\n\nPOST-SCAFFOLD',
  '\n\nDYNAMIC PRODUCT BLUEPRINT',
  '\n\nREQUIRED PRODUCT BLUEPRINT',
  '\n\nRUN MEMORY',
  '\n\nUser follow-up:',
] as const

const FOLLOW_UP_MARKER = '\n\nUser follow-up:'

/** User-authored prompt only (strips run-injected planning/context). */
export function userIntentObjectiveForRouting(objective: string): string {
  let t = objective.trim()
  for (const marker of ROUTING_INTENT_MARKERS) {
    const idx = t.indexOf(marker)
    if (idx >= 0) t = t.slice(0, idx).trim()
  }
  return t
}

/**
 * When the user sends a follow-up on an already-built app, the follow-up text is
 * the current ask. Returns it (trimmed) or null when there is no follow-up.
 */
export function extractUserFollowUp(objective: string): string | null {
  const idx = objective.indexOf(FOLLOW_UP_MARKER)
  if (idx < 0) return null
  const followUp = objective.slice(idx + FOLLOW_UP_MARKER.length).trim()
  return followUp.length > 0 ? followUp : null
}

/**
 * Objective that should drive routing/classification decisions.
 * For a follow-up run this is the follow-up text (the user's current intent on an
 * existing app); otherwise it is the user prompt with injected blocks stripped.
 * This prevents a fix follow-up from inheriting the original "build X" greenfield
 * classification of the run it continues.
 */
export function routingIntentObjective(objective: string): string {
  const followUp = extractUserFollowUp(objective)
  if (followUp) return userIntentObjectiveForRouting(followUp)
  return userIntentObjectiveForRouting(objective)
}
