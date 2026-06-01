import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { userIntentObjectiveForRouting } from '@/lib/agent/greenfield-run-state'

/**
 * Detect iterative enhancement tasks (preserve existing app, surgical edits only).
 * Uses the user prompt slice only — injected run context must not flip routing.
 */

/** New calculator / from-scratch — never iterative enhancement. */
const GREENFIELD_CALCULATOR_PATTERNS = [
  /\b(?:create|build|starting)\s+(?:a\s+)?(?:new\s+)?calculator\s+app\b/i,
  /\b(?:create|build)\s+(?:a\s+)?calculator\s+app\s+from\s+scratch\b/i,
  /\b(?:create|build|start)\s+[\w\s]{0,48}from\s+scratch\b/i,
  /\bnew\s+calculator\s+app\b/i,
  /\bstarting\s+(?:a\s+)?new\s+calculator(?:\s+app)?\b/i,
  /\bcreate\s+(?:a\s+)?calculator\b/i,
  /\bbuild\s+(?:a\s+)?calculator\b/i,
  /\breplace\s+(?:the\s+)?placeholder\s+app\b/i,
  /\bproduction[- ]quality\s+calculator\b/i,
]

/** Explicit enhancement only — must not match greenfield + contract boilerplate alone. */
const ENHANCEMENT_PATTERNS = [
  /\benhance\s+(?:the\s+)?existing\b/i,
  /\benhance\s+(?:the\s+)?current\b/i,
  /\bimprove\s+(?:the\s+)?existing\b/i,
  /\bpolish\s+(?:the\s+)?existing\b/i,
  /\brefine\s+(?:the\s+)?existing\b/i,
  /\bupgrade\s+(?:the\s+)?existing\b/i,
  /\bdo\s+not\s+rebuild\b/i,
  /\bdon'?t\s+rebuild\b/i,
  /\bdo\s+not\s+(?:replace|rewrite)\s+from\s+scratch\b/i,
  /\bnot\s+rebuild\s+from\s+scratch\b/i,
  /\bkeep\s+existing\s+functionality\b/i,
  /\bpreserve\s+(?:existing|working|current)\b/i,
  /\bkeep\s+existing\s+class\s+names\b/i,
  /\biterative\s+enhancement\b/i,
]

export type EnhancementRepairMode = 'iterativeEnhancement' | 'none'

export function isGreenfieldCalculatorIntent(objective: string | undefined): boolean {
  const t = (objective ?? '').trim()
  if (!t) return false
  return GREENFIELD_CALCULATOR_PATTERNS.some((re) => re.test(t))
}

export function isEnhancementIntent(
  objective: string | undefined,
  opts?: { runStartedAsGreenfield?: boolean }
): boolean {
  if (opts?.runStartedAsGreenfield) return false
  const t = userIntentObjectiveForRouting(objective ?? '')
  if (!t) return false
  if (ENHANCEMENT_PATTERNS.some((re) => re.test(t))) return true
  if (isGreenfieldCalculatorIntent(t)) return false
  if (isGreenfieldCreatePrompt(t)) return false
  return false
}

export type { AppTaskRouting as CalculatorTaskRouting } from '@/lib/agent/app-intent'

export {
  resolveAppTaskRouting as resolveCalculatorTaskRouting,
  formatEnhancementRoutingDiagnostic,
} from '@/lib/agent/app-intent'

/** True when file content is a working calculator contract (do not wholesale-replace in enhancement). */
export function isExistingCalculatorContractApp(content: string | undefined): boolean {
  if (!content?.trim()) return false
  return (
    /className=["'][^"']*calc-shell/.test(content) &&
    /className=["'][^"']*calc-grid/.test(content) &&
    /className=["'][^"']*calc-btn/.test(content) &&
    /className=["'][^"']*calc-display/.test(content)
  )
}
