import { isCalculatorAppIntent } from '@/lib/agent/app-intent'
import type { PatchValidationOptions } from '@/lib/agent/patch-validate'
import { isEnhancementIntent } from '@/lib/agent/enhancement-intent'
import { userIntentObjectiveForRouting } from '@/lib/agent/greenfield-run-state'

/** Detect when the user task warrants a full component/file rewrite (not surgical). */

const BROAD_UI_PATTERNS = [
  /\bcreate\s+(?:a\s+)?(?:simple\s+)?counter\s+app\b/i,
  /\bcounter\s+app\s+from\s+scratch\b/i,
  /\bcreate\s+(?:a\s+)?calculator\b/i,
  /\bnew\s+calculator\s+app\b/i,
  /\bstarting\s+(?:a\s+)?new\s+calculator(?:\s+app)?\b/i,
  /\bproduction[- ]quality\s+calculator\b/i,
  /\bcalculator\s+ui\b/i,
  /\bbuild\s+calculator\b/i,
  /\bdemo\s+app\b/i,
  /\bfull\s+ui\s+rebuild\b/i,
  /\breplace\s+(?:the\s+)?placeholder\b/i,
  /\bplaceholder\s+app\b/i,
  /\bturn\s+(this|it)\s+into\b/i,
  /\btransform\s+(this|it)\s+into\b/i,
  /\bconvert\s+(this|it)\s+into\b/i,
  /\breplace\s+(this|the)\b/i,
  /\breplace\s+(this|the)\s+(starter\s+)?app\b/i,
  /\breplace\s+(this|the)\s+ui\b/i,
  /\brewrite\s+(this|the|entire)?\b/i,
  /\brewrite\b/i,
  /\bnew\s+ui\b/i,
  /\brebuild\s+(the\s+)?(ui|app|component|page)\b/i,
  /\bupgrade\s+.+\s+into\b/i,
  /\bbuild\s+(?:a\s+)?(?:production[- ]ready\s+)?(?:mobile[- ]first\s+)?\w[\w\s-]*\s+app\b/i,
  /\bbuild\s+a\s+(dashboard|app|component|new|page)\b/i,
  /\bbuild\s+a\s+\w+\b/i,
  /\bbuild\s+a\s+new\b/i,
  /\bproduction[- ]ready\b/i,
  /\bmobile[- ]first\b/i,
  /\bscaffold\s+(?:a\s+)?(?:new\s+)?app\b/i,
  /\bmake\s+(a\s+)?(dashboard|new|app|page)\b/i,
  /\bcreate\s+a\s+(dashboard|app|page)\b/i,
  /\bfull\s+(ui|page|component|rewrite|redesign)\b/i,
  /\bfrom\s+scratch\b/i,
  /\bnew\s+component\b/i,
  /\bcomplete\s+ui\b/i,
]

const NARROW_EDIT_PATTERNS = [
  /\bfix\s+typo\b/i,
  /\bchange\s+(the\s+)?color\b/i,
  /\bupdate\s+padding\b/i,
  /\bupdate\s+margin\b/i,
  /\bone\s+line\b/i,
  /\bsingle\s+prop\b/i,
  /\brename\s+\w+\s+to\b/i,
  /\badd\s+a\s+comment\b/i,
  /\bremove\s+console\.log\b/i,
]

export function isBroadUiRebuildIntent(objective: string | undefined): boolean {
  const t = userIntentObjectiveForRouting(objective ?? '')
  if (!t) return false
  if (isEnhancementIntent(t)) return false
  if (NARROW_EDIT_PATTERNS.some((re) => re.test(t))) return false
  if (
    /\bdo\s+not\s+rebuild\b/i.test(t) ||
    /\bnot\s+rebuild\s+from\s+scratch\b/i.test(t) ||
    /\bdon'?t\s+rebuild\b/i.test(t)
  ) {
    return false
  }
  return BROAD_UI_PATTERNS.some((re) => re.test(t))
}

/** Broad rebuild + calculator task → eligible for built-in calculator template fallback. */
export function isCalculatorTemplateIntent(objective: string | undefined): boolean {
  if (!objective || !isBroadUiRebuildIntent(objective)) return false
  return isCalculatorAppIntent(objective)
}

/** @deprecated Use isCalculatorTemplateIntent */
export function isCalculatorRebuildIntent(objective: string | undefined): boolean {
  return isCalculatorTemplateIntent(objective)
}

/** Files that may receive a full-file replace on broad rebuild tasks. */
export function isBroadRebuildTargetFile(path: string): boolean {
  const p = path.replace(/\\/g, '/').toLowerCase()
  return (
    p.endsWith('app.tsx') ||
    p.endsWith('app.jsx') ||
    p.endsWith('index.css') ||
    p.endsWith('app.css')
  )
}

export function isBroadRebuildForFile(
  path: string,
  objective: string | undefined
): boolean {
  return isBroadUiRebuildIntent(objective) && isBroadRebuildTargetFile(path)
}

/** Validation opts for full App.tsx / index.css replacement on broad rebuild tasks. */
export function resolveBroadRebuildValidationOpts(
  path: string,
  objective: string | undefined,
  extra?: Partial<PatchValidationOptions>
): PatchValidationOptions {
  const beforeContent = extra?.beforeContent
  const broad =
    isBroadRebuildForFile(path, objective) ||
    (extra?.allowFullRewrite === true &&
      isBroadUiRebuildIntent(objective) &&
      isBroadRebuildTargetFile(path))

  if (broad) {
    return {
      beforeContent,
      allowFullRewrite: true,
      allowLargeDiff: true,
      allowMultiJsxRootChange: true,
    }
  }
  return { beforeContent, ...extra }
}

export function broadRebuildAllowMessage(path: string): string {
  const name = path.replace(/\\/g, '/').split('/').pop() ?? path
  return `Broad rebuild detected — allowing full component replacement for ${name}`
}
