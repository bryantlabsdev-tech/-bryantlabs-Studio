import type { AgentPatch, PatchAstMeta, PatchKind } from '@/types/agent'
import type { AstTargetKind } from '@/types/agent'
import { applySurgicalPatch } from '@/lib/agent/ast/apply'
import { computeLineDiff } from '@/lib/agent/diff'
import { generateId } from '@/lib/utils'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'

export interface RawSurgicalPatchJson {
  file?: string
  path?: string
  action?: string
  summary?: string
  reason?: string
  editIntent?: string
  targetKind?: string
  targetSymbol?: string
  find?: string
  replace?: string
  content?: string
  fullContent?: string
  lineStart?: number
  lineEnd?: number
  append?: string
  prepend?: string
  uncertain?: boolean
  allowFullRewrite?: boolean
}

export const SURGICAL_PATCH_SCHEMA = `[
  {
    "file": "src/components/Example.tsx",
    "action": "update",
    "summary": "Add notification button",
    "editIntent": "Insert a button in the header toolbar",
    "targetKind": "jsx",
    "targetSymbol": "Header",
    "find": "exact existing snippet from indexed file",
    "replace": "replacement snippet only"
  }
]`

export function buildSurgicalPatchPromptRules(): string {
  return `
SURGICAL PATCH RULES (required):
- edit_file allows ONLY: (A) find+replace+summary OR (B) fullContent+summary — never both
- Prefer 10–30 tiny edits over one large rewrite for complex UI tasks
- Use find+replace with EXACT "find" copied verbatim from read_file
- "replace" = smallest change (one prop, one tag, one import line)
- React .tsx/.jsx: form A only — never fullContent unless allowFullRewrite
- targetKind: import | jsx | line_range (optional hints)
- lineStart/lineEnd + replace only on retry — system converts to find+replace
- Never widen scope after validation failure — smaller find each retry
- Preserve formatting, comments, and import order`
}

export async function buildPatchFromRawSurgical(
  item: RawSurgicalPatchJson & { file: string },
  before: string,
  options: {
    summary: string
    uncertain: boolean
    validationNote?: string
    allowFullRewriteFallback?: boolean
    projectId?: string
  }
): Promise<AgentPatch | null> {
  let targetKind = normalizeTargetKind(item.targetKind)
  let targetSymbol = item.targetSymbol

  if (options.projectId && !targetSymbol && item.find) {
    const { resolveSymbolAt } = await import('@/lib/semantic/language-service')
    const lineMatch = item.editIntent?.match(/line\s+(\d+)/i)
    if (lineMatch) {
      const resolved = await resolveSymbolAt(
        options.projectId,
        item.file,
        Number(lineMatch[1]),
        1
      )
      if (resolved) {
        targetSymbol = resolved.name
        targetKind =
          resolved.kind === 'method' ? 'function' : (resolved.kind as typeof targetKind)
      }
    }
  }
  let fullContent = item.fullContent ?? item.content
  if (fullContent?.trim() && isReactFile(item.file)) {
    const pre = preflightTsxForWrite(item.file, fullContent)
    fullContent = pre.content
  }

  const result = await applySurgicalPatch({
    filePath: item.file,
    source: before,
    editIntent: item.editIntent,
    targetKind,
    targetSymbol,
    find: item.find != null ? String(item.find) : undefined,
    replace: item.replace != null ? String(item.replace) : undefined,
    lineStart: item.lineStart,
    lineEnd: item.lineEnd,
    append: item.append,
    prepend: item.prepend,
    fullContent,
    allowFullRewrite: item.allowFullRewrite === true || options.allowFullRewriteFallback === true,
  })

  if (!result.ok) {
    if (
      options.allowFullRewriteFallback &&
      (item.fullContent ?? item.content)?.trim()
    ) {
      const full = item.fullContent ?? item.content ?? ''
      return buildPatchResult(item.file, before, full, 'full_file', options, {
        strategy: 'full_file',
        targetKind,
        targetSymbol: item.targetSymbol,
        editIntent: item.editIntent,
        linesChanged: before.split('\n').length,
        linesTotal: before.split('\n').length,
        minimalEditScore: 15,
        nodesTouched: 0,
        parseValid: true,
        requiresConfirmation: true,
      }, result.error)
    }
    return null
  }

  const kind = result.strategy as PatchKind
  let uncertain = options.uncertain || !result.parseValid || result.requiresConfirmation
  if (result.validationNote) uncertain = true

  const astMeta: PatchAstMeta = {
    strategy: result.strategy,
    targetKind: result.target?.kind ?? targetKind,
    targetSymbol: result.target?.symbol ?? item.targetSymbol,
    editIntent: item.editIntent,
    linesChanged: result.linesChanged,
    linesTotal: result.linesTotal,
    minimalEditScore: result.minimalEditScore,
    nodesTouched: result.nodesTouched,
    parseValid: result.parseValid,
    requiresConfirmation: result.requiresConfirmation,
  }

  return buildPatchResult(
    item.file,
    before,
    result.content,
    kind,
    { ...options, uncertain, validationNote: result.validationNote ?? options.validationNote },
    astMeta
  )
}

/** Build a patch from full before/after content (deterministic repairs). */
export function buildAgentPatchFromContent(
  path: string,
  before: string,
  content: string,
  summary: string,
  kind: PatchKind = 'surgical_replace'
): AgentPatch {
  return buildPatchResult(path, before, content, kind, { summary, uncertain: false }, {
    strategy: kind,
    targetKind: 'line_range',
    editIntent: summary,
    linesChanged: computeLineDiff(before, content).length,
    linesTotal: content.split('\n').length,
    minimalEditScore: 90,
    nodesTouched: 0,
    parseValid: true,
    requiresConfirmation: false,
  })
}

function buildPatchResult(
  path: string,
  before: string,
  content: string,
  kind: PatchKind,
  options: {
    summary: string
    uncertain: boolean
    validationNote?: string
  },
  astMeta: PatchAstMeta,
  errorNote?: string
): AgentPatch {
  const diffLines = computeLineDiff(before, content)
  return {
    id: generateId(),
    path,
    action: 'update',
    summary: options.summary,
    reason: options.summary,
    kind,
    find: undefined,
    replace: undefined,
    content,
    uncertain: options.uncertain,
    beforeContent: before,
    validationNote: errorNote ?? options.validationNote,
    astMeta,
    diffLines,
  }
}

function normalizeTargetKind(raw?: string): AstTargetKind {
  const k = (raw ?? 'unknown').toLowerCase()
  const allowed: AstTargetKind[] = [
    'import',
    'function',
    'jsx',
    'hook',
    'export',
    'type',
    'variable',
    'line_range',
    'unknown',
  ]
  return allowed.includes(k as AstTargetKind) ? (k as AstTargetKind) : 'unknown'
}
