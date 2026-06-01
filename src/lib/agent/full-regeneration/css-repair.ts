import { mergeDuplicateCssRuleBlocks } from '@/lib/agent/full-regeneration/css-rule-blocks'
import { sanitizeAndExtractCss } from '@/lib/agent/full-regeneration/css-sanitize'
import {
  cssErrorSignature,
  validateCssContentDetailed,
  type CssValidationIssue,
} from '@/lib/agent/full-regeneration/css-validate'

export { mergeDuplicateCssRuleBlocks } from '@/lib/agent/full-regeneration/css-rule-blocks'

/** JSON/TS artifacts that leak into stylesheets (e.g. `"failure": true,`). */
const JSON_PROPERTY_LINE_RE =
  /^\s*\\?"[a-zA-Z_][\w-]*\\?"\s*:\s*(?:true|false|null|-?\d+(?:\.\d+)?|"[^"]*")\s*,?\s*$/

/** Standalone quoted token lines: `"failure"` or `\"failure\"`. */
const QUOTED_TOKEN_LINE_RE = /^\s*\\?"[a-zA-Z_][\w-]*\\?"\s*,?\s*$/

/** Property name without value inside a rule block. */
const BARE_JSON_KEY_RE = /^\s*\\?"[a-zA-Z_][\w-]*\\?"\s*:\s*$/

function stripInlineJsonArtifacts(content: string): { content: string; steps: string[] } {
  const steps: string[] = []
  let out = content
  const inlineJson =
    /\\?"[a-zA-Z_][\w-]*\\?"\s*:\s*(?:true|false|null|-?\d+(?:\.\d+)?)\s*,?\s*/g
  if (inlineJson.test(content)) {
    out = content.replace(inlineJson, '')
    steps.push('strip_inline_json_tokens')
  }
  const strayQuoted = /\\?"[a-zA-Z_][\w-]*\\?"\s*,/g
  if (strayQuoted.test(out)) {
    out = out.replace(strayQuoted, '')
    steps.push('strip_stray_quoted_tokens')
  }
  return { content: out, steps }
}

export function repairCssSyntax(content: string): {
  content: string
  steps: string[]
  issuesBefore: CssValidationIssue[]
  issuesAfter: CssValidationIssue[]
} {
  const issuesBefore = validateCssContentDetailed(content).issues
  const steps: string[] = []

  const inline = stripInlineJsonArtifacts(content)
  content = inline.content
  steps.push(...inline.steps)

  const lines = content.split('\n')
  const kept: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const trimmed = line.trim()
    if (!trimmed) {
      kept.push(line)
      continue
    }
    if (trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('//')) {
      kept.push(line)
      continue
    }
    if (
      JSON_PROPERTY_LINE_RE.test(trimmed) ||
      QUOTED_TOKEN_LINE_RE.test(trimmed) ||
      BARE_JSON_KEY_RE.test(trimmed)
    ) {
      steps.push(`remove_invalid_line_${i + 1}`)
      continue
    }
    kept.push(line)
  }

  let repaired = kept.join('\n')
  repaired = repaired.replace(/,\s*}/g, '}')
  repaired = repaired.replace(/{\s*,/g, '{')
  repaired = repaired.replace(/\n{3,}/g, '\n\n')

  const { content: sanitized, steps: sanitizeSteps } = sanitizeAndExtractCss(repaired)
  steps.push(...sanitizeSteps)

  const merged = mergeDuplicateCssRuleBlocks(sanitized)
  if (merged.steps.length) {
    repaired = merged.content
    steps.push(...merged.steps)
  } else {
    repaired = sanitized
  }

  const issuesAfter = validateCssContentDetailed(repaired).issues
  return {
    content: repaired,
    steps,
    issuesBefore,
    issuesAfter,
  }
}

export function prepareCssContentForApply(
  content: string,
  opts?: { skipRepair?: boolean }
): {
  ok: boolean
  content: string
  repaired: boolean
  repairSteps: string[]
  issues: CssValidationIssue[]
  errorSignature: string
} {
  let current = content
  let repaired = false
  const repairSteps: string[] = []

  if (!opts?.skipRepair) {
    const needsSanitize = /```/.test(current) || /^\s*```/m.test(current)
    if (needsSanitize) {
      const sanitized = sanitizeAndExtractCss(current)
      if (sanitized.steps.length) {
        repaired = true
        repairSteps.push(...sanitized.steps)
        current = sanitized.content
      }
    }

    const merged = mergeDuplicateCssRuleBlocks(current)
    if (merged.steps.length) {
      repaired = true
      repairSteps.push(...merged.steps)
      current = merged.content
    }
  }

  let validation = validateCssContentDetailed(current)

  if (!validation.ok && !opts?.skipRepair) {
    const attempt = repairCssSyntax(current)
    if (attempt.steps.length > 0) {
      repaired = true
      repairSteps.push(...attempt.steps)
      current = attempt.content
      validation = validateCssContentDetailed(current)
    }
  }

  return {
    ok: validation.ok,
    content: current,
    repaired,
    repairSteps,
    issues: validation.issues,
    errorSignature: cssErrorSignature(validation.issues),
  }
}
