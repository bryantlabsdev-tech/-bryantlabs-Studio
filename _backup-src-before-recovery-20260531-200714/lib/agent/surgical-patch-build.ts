import type { AgentPatch } from '@/types/agent'
import {
  buildPatchFromRawSurgical,
  type RawSurgicalPatchJson,
} from '@/lib/agent/surgical-patch'
import { applyTolerantFindReplace } from '@/lib/agent/ast/find-replace-tolerant'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import { prepareCssContentForApply } from '@/lib/agent/full-regeneration/css-repair'
import { isRunCreatedReactComponent } from '@/lib/agent/run-created-component-edit'
import {
  isPathInRunCreated,
  synthesizeFullContentForRunCreated,
} from '@/lib/agent/run-created-files'

export type PatchBuildStrategy =
  | 'surgical_replace'
  | 'smaller_surgical_replace'
  | 'new_file_full_replace'
  | 'css_full_content'

export interface PatchBuildFailureDetails {
  path: string
  strategiesAttempted: PatchBuildStrategy[]
  find: string
  replace: string
  fullContent: string
  beforeContent: string
  lastError: string
  isRunCreatedFile: boolean
  hasFullContent: boolean
  fallbackUsed: PatchBuildStrategy | 'none'
}

export interface BuildPatchWithFallbacksOptions {
  summary: string
  uncertain?: boolean
  projectId?: string
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: string[]
}

export interface BuildPatchWithFallbacksResult {
  patch: AgentPatch | null
  strategy?: PatchBuildStrategy
  failure?: PatchBuildFailureDetails
  isRunCreatedFile?: boolean
  hasFullContent?: boolean
  fallbackUsed?: PatchBuildStrategy | 'none'
}

function looksLikeCompleteTsx(content: string): boolean {
  const t = content.trim()
  return (
    /export\s+default\s+function\s+\w+/.test(t) ||
    /export\s+default\s+\w+/.test(t) ||
    (t.includes('return') && t.includes('(') && t.length > 40)
  )
}

function resolveFullReplaceCandidate(
  raw: RawSurgicalPatchJson,
  replace: string,
  before: string,
  runCreatedReact: boolean
): string {
  const fromRaw = raw.fullContent ?? raw.content ?? ''
  if (fromRaw.trim()) return fromRaw.trim()

  if (looksLikeCompleteTsx(replace)) return replace.trim()

  if (runCreatedReact) {
    const synthesized = synthesizeFullContentForRunCreated(before, replace, raw.file ?? '')
    if (synthesized.trim()) return synthesized.trim()
  }

  if (runCreatedReact && replace.trim().length >= 12) {
    return replace.trim()
  }

  return ''
}

function formatFailureLog(f: PatchBuildFailureDetails): string {
  const findPreview = f.find.length > 400 ? `${f.find.slice(0, 400)}…` : f.find
  const replacePreview = f.replace.length > 400 ? `${f.replace.slice(0, 400)}…` : f.replace
  const beforePreview =
    f.beforeContent.length > 600 ? `${f.beforeContent.slice(0, 600)}…` : f.beforeContent

  return [
    'PATCH BUILD FAILED',
    `path: ${f.path}`,
    `isRunCreatedFile: ${f.isRunCreatedFile}`,
    `hasFullContent: ${f.hasFullContent}`,
    `fallbackUsed: ${f.fallbackUsed}`,
    `strategies tried: ${f.strategiesAttempted.join(' → ')}`,
    `last error: ${f.lastError}`,
    '--- find ---',
    findPreview || '(empty)',
    '--- replace ---',
    replacePreview || '(empty)',
    '--- current file ---',
    beforePreview,
  ].join('\n')
}

export function logPatchBuildDecision(details: {
  path: string
  isRunCreatedFile: boolean
  hasFullContent: boolean
  fallbackUsed: PatchBuildStrategy | 'none'
}): void {
  if (import.meta.env.DEV) {
    console.debug(
      '[patch-build]',
      `isRunCreatedFile=${details.isRunCreatedFile} hasFullContent=${details.hasFullContent} fallbackUsed=${details.fallbackUsed} path=${normalizeRepoPath(details.path)}`
    )
  }
}

function logPatchBuildFailure(f: PatchBuildFailureDetails): void {
  if (import.meta.env.DEV) {
    console.debug('[patch-build]', formatFailureLog(f))
  }
}

async function tryNewFileFullReplace(
  raw: RawSurgicalPatchJson & { file: string },
  before: string,
  replace: string,
  options: BuildPatchWithFallbacksOptions,
  runCreatedReact: boolean
): Promise<AgentPatch | null> {
  const candidate = resolveFullReplaceCandidate(raw, replace, before, runCreatedReact)
  if (!candidate.trim()) return null

  let content = candidate
  if (isReactFile(raw.file)) {
    content = preflightTsxForWrite(raw.file, content).content
  }

  const fullRaw: RawSurgicalPatchJson & { file: string } = {
    ...raw,
    find: undefined,
    replace: undefined,
    fullContent: content,
    allowFullRewrite: true,
  }

  return buildPatchFromRawSurgical(fullRaw, before, {
    summary: options.summary,
    uncertain: options.uncertain ?? false,
    projectId: options.projectId,
    allowFullRewriteFallback: true,
  })
}

async function tryCssFullContentPatch(
  raw: RawSurgicalPatchJson & { file: string },
  before: string,
  fullContentRaw: string,
  options: BuildPatchWithFallbacksOptions
): Promise<AgentPatch | null> {
  if (!fullContentRaw.trim()) return null

  const prep = prepareCssContentForApply(fullContentRaw)
  if (!prep.ok) return null

  const fullRaw: RawSurgicalPatchJson & { file: string } = {
    ...raw,
    find: undefined,
    replace: undefined,
    fullContent: prep.content,
    allowFullRewrite: true,
  }

  return buildPatchFromRawSurgical(fullRaw, before, {
    summary: options.summary,
    uncertain: options.uncertain ?? false,
    projectId: options.projectId,
    allowFullRewriteFallback: true,
  })
}

async function trySmallerSurgicalReplace(
  raw: RawSurgicalPatchJson & { file: string },
  before: string,
  find: string,
  replace: string,
  options: BuildPatchWithFallbacksOptions
): Promise<AgentPatch | null> {
  const tolerant = applyTolerantFindReplace(before, find, replace, {
    allowSmallerSnippet: true,
  })
  if (!tolerant.ok || tolerant.content === before) return null

  const tolerantRaw: RawSurgicalPatchJson & { file: string } = {
    ...raw,
    find: undefined,
    replace: undefined,
    fullContent: tolerant.content,
    allowFullRewrite: true,
  }

  return buildPatchFromRawSurgical(tolerantRaw, before, {
    summary: options.summary,
    uncertain: options.uncertain ?? false,
    projectId: options.projectId,
    allowFullRewriteFallback: true,
  })
}

/**
 * Build patch with surgical → CSS/full-file or smaller surgical fallbacks.
 * Run-created React components use new_file_full_replace only — not run-created CSS.
 */
export async function buildPatchWithFallbacks(
  raw: RawSurgicalPatchJson & { file: string },
  before: string,
  options: BuildPatchWithFallbacksOptions
): Promise<BuildPatchWithFallbacksResult> {
  const strategiesAttempted: PatchBuildStrategy[] = []
  const find = raw.find != null ? String(raw.find) : ''
  const replace = raw.replace != null ? String(raw.replace) : ''
  const fullContentRaw = raw.fullContent ?? raw.content ?? ''
  const runCreated = isPathInRunCreated(
    raw.file,
    options.runCreatedFiles,
    options.runCreatedFilePaths
  )
  const runCreatedReact = isRunCreatedReactComponent(raw.file, runCreated)
  const isCss = isStylesheetPath(raw.file)
  const hasFullContent = Boolean(fullContentRaw.trim())

  logPatchBuildDecision({
    path: raw.file,
    isRunCreatedFile: runCreated,
    hasFullContent,
    fallbackUsed: 'none',
  })

  // 1. Surgical when find is present (including run-created CSS)
  if (find.trim()) {
    strategiesAttempted.push('surgical_replace')
    const patch = await buildPatchFromRawSurgical(raw, before, {
      summary: options.summary,
      uncertain: options.uncertain ?? false,
      projectId: options.projectId,
      allowFullRewriteFallback: false,
    })
    if (patch) {
      logPatchBuildDecision({
        path: raw.file,
        isRunCreatedFile: runCreated,
        hasFullContent,
        fallbackUsed: 'surgical_replace',
      })
      return {
        patch,
        strategy: 'surgical_replace',
        isRunCreatedFile: runCreated,
        hasFullContent,
        fallbackUsed: 'surgical_replace',
      }
    }
  }

  // 2. Run-created file with bundle/fullContent and no find — full file write (.ts, .tsx, etc.)
  if (runCreated && hasFullContent && !find.trim() && !isCss) {
    strategiesAttempted.push('new_file_full_replace')
    const patch = await tryNewFileFullReplace(raw, before, replace, options, runCreatedReact)
    if (patch) {
      logPatchBuildDecision({
        path: raw.file,
        isRunCreatedFile: runCreated,
        hasFullContent: true,
        fallbackUsed: 'new_file_full_replace',
      })
      return {
        patch,
        strategy: 'new_file_full_replace',
        isRunCreatedFile: runCreated,
        hasFullContent: true,
        fallbackUsed: 'new_file_full_replace',
      }
    }
  }

  // 3. Run-created React with find/replace miss — full component replacement (never for CSS)
  if (runCreatedReact) {
    strategiesAttempted.push('new_file_full_replace')
    const patch = await tryNewFileFullReplace(raw, before, replace, options, true)
    if (patch) {
      logPatchBuildDecision({
        path: raw.file,
        isRunCreatedFile: true,
        hasFullContent: true,
        fallbackUsed: 'new_file_full_replace',
      })
      return {
        patch,
        strategy: 'new_file_full_replace',
        isRunCreatedFile: true,
        hasFullContent: true,
        fallbackUsed: 'new_file_full_replace',
      }
    }
  }

  // 4. Stylesheets — fullContent with CSS validation, then smaller surgical
  if (isCss) {
    if (hasFullContent) {
      strategiesAttempted.push('css_full_content')
      const cssPatch = await tryCssFullContentPatch(raw, before, fullContentRaw, options)
      if (cssPatch) {
        logPatchBuildDecision({
          path: raw.file,
          isRunCreatedFile: runCreated,
          hasFullContent: true,
          fallbackUsed: 'css_full_content',
        })
        return {
          patch: cssPatch,
          strategy: 'css_full_content',
          isRunCreatedFile: runCreated,
          hasFullContent: true,
          fallbackUsed: 'css_full_content',
        }
      }
    }

    if (find.trim()) {
      strategiesAttempted.push('smaller_surgical_replace')
      const smaller = await trySmallerSurgicalReplace(raw, before, find, replace, options)
      if (smaller) {
        logPatchBuildDecision({
          path: raw.file,
          isRunCreatedFile: runCreated,
          hasFullContent,
          fallbackUsed: 'smaller_surgical_replace',
        })
        return {
          patch: smaller,
          strategy: 'smaller_surgical_replace',
          isRunCreatedFile: runCreated,
          hasFullContent,
          fallbackUsed: 'smaller_surgical_replace',
        }
      }
    }
  } else if (find.trim()) {
    strategiesAttempted.push('smaller_surgical_replace')
    const smaller = await trySmallerSurgicalReplace(raw, before, find, replace, options)
    if (smaller) {
      logPatchBuildDecision({
        path: raw.file,
        isRunCreatedFile: runCreated,
        hasFullContent,
        fallbackUsed: 'smaller_surgical_replace',
      })
      return {
        patch: smaller,
        strategy: 'smaller_surgical_replace',
        isRunCreatedFile: runCreated,
        hasFullContent,
        fallbackUsed: 'smaller_surgical_replace',
      }
    }
  }

  const failure: PatchBuildFailureDetails = {
    path: raw.file,
    strategiesAttempted,
    find,
    replace,
    fullContent: fullContentRaw,
    beforeContent: before,
    lastError: runCreatedReact
      ? 'Run-created React component: surgical replace failed and full-file fallback could not build a patch'
      : isCss
        ? 'CSS edit failed — provide valid fullContent or a find+replace that matches the file'
        : 'All patch build strategies failed',
    isRunCreatedFile: runCreated,
    hasFullContent,
    fallbackUsed: 'none',
  }
  logPatchBuildFailure(failure)

  return {
    patch: null,
    failure,
    isRunCreatedFile: runCreated,
    hasFullContent,
    fallbackUsed: 'none',
  }
}

export function formatPatchBuildFailureForModel(
  failure: PatchBuildFailureDetails
): string {
  const path = failure.path
  const runCreatedReact = isRunCreatedReactComponent(path, failure.isRunCreatedFile)
  const css = isStylesheetPath(path)

  let hint: string
  if (css) {
    hint =
      'Provide valid CSS fullContent or find+replace (find must include replace). Do not use React component wording.'
  } else if (runCreatedReact) {
    hint = failure.hasFullContent
      ? 'Full content was provided but patch build failed — fix syntax/exports and retry.'
      : 'This file was created in the current run — provide full component text in fullContent.'
  } else {
    hint = 'Adjust find to match current file exactly, or use a smaller unique snippet.'
  }

  return `${formatFailureLog(failure)}\n\n${hint}`
}
