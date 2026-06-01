import type { AppSettings } from '@/types'
import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { extractJsonObject } from '@/lib/agent/parse'
import { buildGenericCssScaffold } from '@/lib/agent/full-regeneration/generic-scaffold'
import { verifyImplementationCompleteness } from '@/lib/agent/implementation-verify'
import {
  containsPlaceholderScaffoldContent,
  MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
  shouldAllowGenericScaffoldFallback,
} from '@/lib/agent/scaffold-guard'
import { FULL_REGEN_IMPLEMENTATION_CONTRACT } from '@/lib/agent/full-regeneration/types'
import { isMeaningfulContentChange } from '@/lib/agent/full-regeneration/hash'
import {
  CHUNKED_CSS_REGENERATION_MESSAGE,
  estimateCssRegenerationBudget,
  resolveCssRegenerationStrategy,
  type CssRegenerationBudget,
} from '@/lib/agent/full-regeneration/css-regeneration-policy'
import { sanitizeAndExtractCss } from '@/lib/agent/full-regeneration/css-sanitize'
import {
  formatCssValidation,
  validateCssContent,
} from '@/lib/agent/full-regeneration/css-validate'
import type {
  FullRegenerationPipelineResult,
  RunFullRegenerationPipelineOpts,
} from '@/lib/agent/full-regeneration/types'

export const CSS_REGEN_JSON_CONTRACT = `Return ONLY valid JSON (no markdown, no prose):
{
  "path": "src/index.css",
  "fullContent": "...complete CSS only...",
  "summary": "short description"
}`

export const CSS_FULL_REGEN_FAILURE_MESSAGE =
  'Full CSS regeneration failed — model output could not be validated.'

export const CSS_SURGICAL_PREFERRED_MESSAGE =
  'Stylesheet is too large for a full rewrite on this model. Prefer surgical edit_file patches or scoped class updates.'

export interface CssRegenSection {
  id: string
  label: string
  comment: string
}

export const CSS_REGEN_SECTIONS: CssRegenSection[] = [
  { id: 'root_theme', label: 'root/theme', comment: '=== root / theme ===' },
  { id: 'layout', label: 'layout', comment: '=== layout ===' },
  { id: 'cards', label: 'cards', comment: '=== cards ===' },
  { id: 'buttons', label: 'buttons', comment: '=== buttons ===' },
  { id: 'animations', label: 'animations', comment: '=== animations ===' },
  { id: 'responsive', label: 'responsive', comment: '=== responsive ===' },
]

const SECTION_SELECTOR_HINTS: Record<string, string> = {
  root_theme: ':root',
  layout: '.app, .app-scaffold, main',
  cards: '.card, .scaffold-section',
  buttons: '.btn, .scaffold-btn, button',
  animations: '@keyframes',
  responsive: '@media',
}

/** Re-attach selector when the model returned only a declaration block. */
export function ensureCssSectionSelector(sectionId: string, content: string): string {
  const c = content.trim()
  if (!c.startsWith('{')) return c
  const hint = SECTION_SELECTOR_HINTS[sectionId]
  if (!hint) return c
  if (sectionId === 'animations' && !c.includes('@keyframes')) {
    return `@keyframes fadeIn ${c}`
  }
  if (sectionId === 'responsive' && !c.startsWith('@media')) {
    return `@media (max-width: 768px) ${c}`
  }
  return `${hint.split(',')[0]!.trim()} ${c}`
}

const CSS_SECTION_PROMPT = `You generate ONE section of a stylesheet for a React app.
Return ONLY valid CSS for the requested section — no markdown fences, no prose.
Use standard CSS syntax. Prefer class selectors matching the task.`

function extractCssFromModelRaw(raw: string): { content: string; steps: string[] } {
  const obj = extractJsonObject<{ fullContent?: string }>(raw)
  const payload = obj.data as { fullContent?: string } | null
  if (payload && typeof payload.fullContent === 'string' && payload.fullContent.trim()) {
    return sanitizeAndExtractCss(payload.fullContent)
  }
  return sanitizeAndExtractCss(raw)
}

function preserveCssPreamble(before: string): string {
  const lines = before.split('\n')
  const preamble: string[] = []
  for (const line of lines) {
    const t = line.trim()
    if (
      /^@import\b/i.test(t) ||
      /^@charset\b/i.test(t) ||
      /^@tailwind\b/i.test(t) ||
      /^@layer\b/i.test(t) ||
      /^@plugin\b/i.test(t) ||
      /^\/\*\s*tailwind/i.test(t)
    ) {
      preamble.push(line)
      continue
    }
    if (!t && preamble.length > 0) {
      preamble.push(line)
      continue
    }
    if (preamble.length > 0 && !t) preamble.push(line)
    if (t && !/^(@|\/\*)/.test(t) && preamble.length > 0) break
    if (t && !/^(@|\/\*)/.test(t)) break
  }
  return preamble.join('\n').trim()
}

export function mergeCssSections(
  preamble: string,
  sections: { comment: string; content: string }[],
  existingTail = ''
): string {
  const parts: string[] = []
  if (preamble.trim()) parts.push(preamble.trim())
  for (const s of sections) {
    const block = s.content.trim()
    if (!block) continue
    parts.push(`/* ${s.comment.replace(/^\/\*\s*|\s*\*\/$/g, '')} */`)
    parts.push(block)
  }
  if (existingTail.trim()) parts.push(existingTail.trim())
  const merged = parts.join('\n\n')
  return merged.endsWith('\n') ? merged : `${merged}\n`
}

export async function generateCssRegenModelRaw(opts: {
  path: string
  objective: string
  before: string
  settings: AppSettings
  sectionLabel?: string
  correctionNote?: string
}): Promise<string | null> {
  const sectionNote = opts.sectionLabel
    ? `\n\nGenerate ONLY the "${opts.sectionLabel}" section rules.`
    : ''
  const correction = opts.correctionNote ? `\n\n${opts.correctionNote}` : ''

  try {
    const raw = await completeChatForAgent(
      opts.settings,
      [
        {
          role: 'system',
          content: `${CSS_SECTION_PROMPT}\n${FULL_REGEN_IMPLEMENTATION_CONTRACT}\n${CSS_REGEN_JSON_CONTRACT}`,
        },
        {
          role: 'user',
          content: `Rewrite styles for the task.\n\nTask: ${opts.objective}\n\nFile: ${opts.path}${sectionNote}${correction}\n\nExisting CSS (preserve preamble directives; you may replace rules below):\n${opts.before.slice(0, 5000)}`,
        },
      ],
      {
        mode: 'ask-repo',
        temperature: 0.15,
        numPredict: opts.sectionLabel ? 2048 : 4096,
        requestKind: 'full_regeneration',
        broadRebuild: true,
        format: 'json',
      }
    )
    return raw.trim() || null
  } catch {
    return null
  }
}

async function runChunkedCssGeneration(opts: {
  path: string
  objective: string
  before: string
  settings: AppSettings
  budget: CssRegenerationBudget
  generateRaw?: (section: CssRegenSection) => Promise<string | null>
}): Promise<{ ok: boolean; content: string; steps: string[]; repairs: string[] }> {
  const steps: string[] = ['chunked_css_regeneration']
  const repairs: string[] = []
  const preamble = preserveCssPreamble(opts.before)
  const generate =
    opts.generateRaw ??
    (async (section: CssRegenSection) =>
      generateCssRegenModelRaw({
        path: opts.path,
        objective: opts.objective,
        before: opts.before,
        settings: opts.settings,
        sectionLabel: section.label,
      }))

  const built: { comment: string; content: string }[] = []

  for (const section of CSS_REGEN_SECTIONS) {
    const raw = await generate(section)
    if (!raw) {
      repairs.push(`section_${section.id}_empty`)
      continue
    }
    const { content, steps: extractSteps } = extractCssFromModelRaw(raw)
    steps.push(`section_${section.id}`, ...extractSteps)
    if (content.trim()) {
      built.push({
        comment: section.comment,
        content: ensureCssSectionSelector(section.id, content),
      })
    }
  }

  if (built.length === 0) {
    return { ok: false, content: '', steps, repairs }
  }

  const merged = mergeCssSections(preamble, built)
  repairs.push(`merged_${built.length}_sections`)
  return { ok: true, content: merged, steps, repairs }
}

function processCssCandidate(raw: string, stepsAcc: string[]): string {
  const { content, steps } = extractCssFromModelRaw(raw)
  stepsAcc.push(...steps)
  if (steps.length === 0) stepsAcc.push('extract_css')
  return content
}

/**
 * CSS-specific full regeneration — chunked for large/weak models, JSON mode, CSS validation.
 */
export async function runCssRegenerationPipeline(
  opts: RunFullRegenerationPipelineOpts
): Promise<FullRegenerationPipelineResult> {
  const { path, objective, before, settings } = opts
  const sanitizeSteps: string[] = []
  const repairs: string[] = []
  const model = settings?.model ?? ''
  const budget = estimateCssRegenerationBudget(before, objective)
  const strategy = opts.rawModelOutput
    ? {
        mode: 'full' as const,
        reason: 'raw_provided',
        budget,
      }
    : resolveCssRegenerationStrategy({
        budget,
        model,
        settings,
        forceChunked: opts.forceChunkedCss,
      })

  if (strategy.statusMessage) {
    sanitizeSteps.push(strategy.statusMessage)
  }

  if (strategy.mode === 'surgical_preferred') {
    return {
      ok: false,
      fullContent: null,
      summary: '',
      parseMode: null,
      sanitizeSteps,
      repairs,
      repairAttempts: 0,
      usedGenericScaffold: false,
      validation: null,
      noOp: false,
      failureMessage: CSS_SURGICAL_PREFERRED_MESSAGE,
    }
  }

  let content = ''
  let parseMode: FullRegenerationPipelineResult['parseMode'] = null

  if (strategy.mode === 'chunked') {
    if (!settings) {
      return {
        ok: false,
        fullContent: null,
        summary: '',
        parseMode: null,
        sanitizeSteps,
        repairs,
        repairAttempts: 0,
        usedGenericScaffold: false,
        validation: null,
        noOp: false,
        failureMessage: 'Could not generate file content',
      }
    }

    const chunked = await runChunkedCssGeneration({
      path,
      objective,
      before,
      settings,
      budget,
      generateRaw: opts.cssSectionChat
        ? async (section) => opts.cssSectionChat!(section.label, before)
        : undefined,
    })
    sanitizeSteps.push(...chunked.steps)
    repairs.push(...chunked.repairs)
    if (!chunked.ok) {
      return {
        ok: false,
        fullContent: null,
        summary: CHUNKED_CSS_REGENERATION_MESSAGE,
        parseMode: null,
        sanitizeSteps,
        repairs,
        repairAttempts: 0,
        usedGenericScaffold: false,
        validation: null,
        noOp: false,
        failureMessage: 'Could not generate file content',
      }
    }
    content = chunked.content
    parseMode = 'extracted'
  } else {
    let raw: string | null = opts.rawModelOutput ?? null
    if (raw == null && settings) {
      raw = await generateCssRegenModelRaw({ path, objective, before, settings })
    }
    if (raw == null) {
      return {
        ok: false,
        fullContent: null,
        summary: '',
        parseMode: null,
        sanitizeSteps,
        repairs,
        repairAttempts: 0,
        usedGenericScaffold: false,
        validation: null,
        noOp: false,
        failureMessage: 'Could not generate file content',
      }
    }

    if (extractJsonObject(raw).data) parseMode = 'json'
    else parseMode = 'plain_tsx'

    content = processCssCandidate(raw, sanitizeSteps)

    let validation = validateCssContent(content)
    if (!validation.ok && settings && !opts.rawModelOutput) {
      const repairRaw = await generateCssRegenModelRaw({
        path,
        objective,
        before,
        settings,
        correctionNote: `Fix CSS errors: ${formatCssValidation(validation)}. Return complete corrected CSS JSON only.`,
      })
      if (repairRaw) {
        sanitizeSteps.push('css_correction_retry')
        content = processCssCandidate(repairRaw, sanitizeSteps)
        validation = validateCssContent(content)
        repairs.push('css_correction_retry')
      }
    }
  }

  let validation = validateCssContent(content)
  let usedGenericScaffold = false

  const allowScaffold =
    opts.skipGenericScaffold === true
      ? false
      : shouldAllowGenericScaffoldFallback(objective, {
          allowGenericScaffold: opts.allowGenericScaffold,
        })

  if (!validation.ok && allowScaffold) {
    content = buildGenericCssScaffold(objective)
    validation = validateCssContent(content)
    usedGenericScaffold = true
    sanitizeSteps.push('generic_css_scaffold_fallback')
    repairs.push('generic_css_scaffold')
  } else if (!validation.ok) {
    sanitizeSteps.push('skip_generic_scaffold')
  }

  if (!validation.ok) {
    return {
      ok: false,
      fullContent: null,
      summary: strategy.statusMessage ?? '',
      parseMode,
      sanitizeSteps,
      repairs,
      repairAttempts: 0,
      usedGenericScaffold: false,
      validation,
      noOp: false,
      failureMessage: MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
    }
  }

  if (containsPlaceholderScaffoldContent(content) && !allowScaffold) {
    return {
      ok: false,
      fullContent: null,
      summary: strategy.statusMessage ?? '',
      parseMode,
      sanitizeSteps,
      repairs,
      repairAttempts: 0,
      usedGenericScaffold: false,
      validation,
      noOp: false,
      failureMessage: MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
    }
  }

  if (!isMeaningfulContentChange(before, content)) {
    return {
      ok: false,
      fullContent: content,
      summary: strategy.statusMessage ?? 'CSS regeneration',
      parseMode,
      sanitizeSteps,
      repairs,
      repairAttempts: 0,
      usedGenericScaffold,
      validation,
      noOp: true,
      failureMessage: 'No meaningful file change',
    }
  }

  const implCheck = verifyImplementationCompleteness({
    content,
    before,
    objective,
    path,
    allowScaffold,
  })
  if (!implCheck.ok) {
    sanitizeSteps.push('implementation_verify_rejected')
    return {
      ok: false,
      fullContent: null,
      summary: strategy.statusMessage ?? '',
      parseMode,
      sanitizeSteps,
      repairs,
      repairAttempts: 0,
      usedGenericScaffold: false,
      validation,
      noOp: false,
      failureMessage: implCheck.failureMessage ?? MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
    }
  }

  return {
    ok: true,
    fullContent: content,
    summary: strategy.statusMessage
      ? `${strategy.statusMessage} — ${usedGenericScaffold ? 'generic CSS scaffold' : 'CSS regeneration'}`
      : usedGenericScaffold
        ? 'Generic CSS scaffold'
        : 'CSS regeneration',
    parseMode,
    sanitizeSteps,
    repairs,
    repairAttempts: 0,
    usedGenericScaffold,
    validation,
    noOp: false,
  }
}
