import { normalizeRepoPath } from '@/lib/repo/source-quality'
import {
  formatCssValidationIssuesForModel,
  type CssValidationIssue,
} from '@/lib/agent/full-regeneration/css-validate'
import { prepareCssContentForApply } from '@/lib/agent/full-regeneration/css-repair'

const STYLE_PATH_RE = /\.(css|scss)(?:\.module)?$/i

export function isStylesheetPath(path: string): boolean {
  return STYLE_PATH_RE.test(normalizeRepoPath(path) || path)
}

export function isPrimaryAppStylesheet(path: string): boolean {
  const norm = normalizeRepoPath(path)
  if (!norm) return false
  return /\/(index|app|styles|global)\.(css|scss)$/i.test(norm) || norm === 'src/styles.css'
}

export interface CssPostEditResult {
  ok: boolean
  content: string
  repaired: boolean
  repairSteps: string[]
  issues: CssValidationIssue[]
  errorSignature: string
}

export function validateAndRepairStylesheetContent(
  content: string,
  opts?: { skipRepair?: boolean }
): CssPostEditResult {
  return prepareCssContentForApply(content, opts)
}

export function buildCssForceFullContentPrompt(path: string): string {
  return (
    `CSS edit on "${path}" failed 3 times with find but no replace.\n` +
    'Stop using find alone. Return form B only:\n' +
    `{ "path": "${path}", "fullContent": "<entire valid CSS file>", "summary": "…" }\n` +
    'Provide valid CSS fullContent or find+replace (find must include replace).'
  )
}

export function formatCssPostEditFailure(path: string, result: CssPostEditResult): string {
  return (
    `CSS validation failed for ${path} — patch was NOT applied.\n` +
    `${formatCssValidationIssuesForModel(result.issues)}\n` +
    (result.repaired
      ? `Automatic repair attempted (${result.repairSteps.join(', ')}) but CSS is still invalid.\n`
      : '') +
    'Return valid CSS only (selectors, properties, values). Do not paste JSON like `"failure": true`.'
  )
}
