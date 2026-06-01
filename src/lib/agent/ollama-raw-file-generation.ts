import type { AppSettings } from '@/types'
import type { AIProviderId } from '@/lib/ai/types'
import { stripMarkdownFences } from '@/lib/agent/full-regeneration/sanitize'
import { isAppEntryFile } from '@/lib/agent/app-creation-fallback'
import { validateAppEntryTsxFullContent } from '@/lib/agent/app-tsx-full-content'
import { validateRawFileContent } from '@/lib/agent/broad-ui-direct-generation'
import { isStylesheetPath, validateAndRepairStylesheetContent } from '@/lib/agent/css-post-edit'
import { parseTsxOfficial, isTsxPath } from '@/lib/agent/tsx-official-parse'
import {
  classifyBundleParseFailureReason,
  JSON_TRUNCATED_CODE,
} from '@/lib/agent/multi-file-bundle-parse'
import type { DynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { applyGreenfieldStreamOptions } from '@/lib/agent/greenfield-run-policy'
import { normalizeAppEntrySourceIfNeeded } from '@/lib/agent/app-tsx-source-normalize'

export { JSON_TRUNCATED_CODE, classifyBundleParseFailureReason }

export const OLLAMA_RAW_MODE_RETURNED_BUNDLE = 'ollama_raw_mode_returned_bundle'
export const SINGLE_FILE_PARSE_FAILED = 'single_file_parse_failed'

export const OLLAMA_RAW_SINGLE_FILE_SYSTEM_PROMPT =
  'Return ONLY the raw source code for this one file. Do not return JSON. Do not wrap in markdown. Do not include explanations.'

export function shouldUseOllamaSingleFileRawMode(
  provider: string,
  pathCount: number
): boolean {
  return provider === 'ollama' && pathCount === 1
}

export function formatOllamaSingleFileRawModeLog(enabled: boolean): string {
  return `ollamaSingleFileRawMode=${enabled}`
}

export function formatSingleFilePathLog(path: string): string {
  return `singleFilePath=${path}`
}

export function formatSingleFilePromptModeLog(mode: string): string {
  return `singleFilePromptMode=${mode}`
}

export function formatRawResponseStartsWithLog(prefix: string): string {
  const safe = prefix.replace(/\s+/g, ' ').slice(0, 80)
  return `rawResponseStartsWith=${JSON.stringify(safe)}`
}

export function formatOllamaRawReturnedBundleLog(returned: boolean): string {
  return `ollamaRawReturnedBundle=${returned}`
}

export function formatRawContentCharsLog(chars: number): string {
  return `rawContentChars=${chars}`
}

export function formatSingleFileParsePassedLog(passed: boolean): string {
  return `singleFileParsePassed=${passed}`
}

export function formatSingleFileParseDetailLog(detail: string): string {
  const safe = detail.replace(/\s+/g, ' ').slice(0, 200)
  return `singleFileParseDetail=${JSON.stringify(safe)}`
}

/** Shell / entry files first so partial bundle runs recover App.tsx and index.css early. */
export function sortPathsShellFirst(paths: string[]): string[] {
  const priority = (p: string): number => {
    const norm = normalizeRepoPath(p)
    if (isAppEntryFile(norm)) return 0
    if (isStylesheetPath(norm) && /index\.css$/i.test(norm)) return 1
    if (/main\.(tsx|jsx)$/i.test(norm)) return 2
    return 3
  }
  return [...new Set(paths.map((p) => normalizeRepoPath(p) || p))].sort((a, b) => {
    const pa = priority(a)
    const pb = priority(b)
    if (pa !== pb) return pa - pb
    return a.localeCompare(b)
  })
}

export function formatSingleFileAppliedLog(applied: boolean): string {
  return `singleFileApplied=${applied}`
}

export function buildOllamaRawSingleFileStreamOptions(settings: AppSettings) {
  return buildRawSingleFileStreamOptions(settings, false, 'ollama')
}

export function buildRawSingleFileStreamOptions(
  settings: AppSettings,
  useCloud: boolean,
  resolvedProvider?: AIProviderId
) {
  const provider: AIProviderId = resolvedProvider ?? (useCloud ? 'gemini' : 'ollama')

  return applyGreenfieldStreamOptions(
    {
      mode: 'ask-repo',
      requestKind: 'patch',
      resolvedProvider: provider,
      useAutoRouting: false,
      forceLocal: provider === 'ollama',
      forceCloud: provider !== 'ollama',
      preferredCloud: provider !== 'ollama' ? provider : undefined,
      multiFile: false,
      broadRebuild: false,
      numPredict: 16384,
    },
    { scaffoldMode: false, settings }
  )
}

export function resolveBlueprintFileRole(
  path: string,
  blueprint: DynamicAppBlueprint
): string {
  const norm = normalizeRepoPath(path)
  const spec = blueprint.files.find((f) => normalizeRepoPath(f.path) === norm)
  if (spec) return `${spec.label} (${spec.role})`
  return 'application source module'
}

export function buildOllamaRawSingleFileUserPrompt(
  path: string,
  objective: string,
  fileRole: string,
  strict?: boolean,
  contractBlock?: string,
  validationErrors?: string[]
): string {
  const lines = [
    `Target path: ${path}`,
    `File role: ${fileRole}`,
    contractBlock ?? '',
    validationErrors?.length
      ? `Fix these validation errors:\n${validationErrors.map((e) => `- ${e}`).join('\n')}`
      : '',
    `Task: ${objective}`,
  ]
  if (strict) {
    lines.push(
      'CRITICAL: Output must begin with valid source code (import, export, const, function, or block comment). Never output structured wrappers or prose.'
    )
  }
  return lines.join('\n')
}

/** @deprecated Use buildOllamaRawSingleFileUserPrompt — kept for tests migrating off old wording. */
export function buildOllamaSingleFileUserPrompt(
  path: string,
  objective: string,
  _blueprintSummary: string,
  _planBlock?: string
): string {
  return buildOllamaRawSingleFileUserPrompt(path, objective, 'application source module')
}

export function buildOllamaRawSingleFileChatMessages(
  path: string,
  objective: string,
  blueprint: DynamicAppBlueprint,
  opts?: { strict?: boolean; contractBlock?: string; validationErrors?: string[] }
): Array<{ role: 'system' | 'user'; content: string }> {
  const fileRole = resolveBlueprintFileRole(path, blueprint)
  return [
    { role: 'system', content: OLLAMA_RAW_SINGLE_FILE_SYSTEM_PROMPT },
    {
      role: 'user',
      content: buildOllamaRawSingleFileUserPrompt(
        path,
        objective,
        fileRole,
        opts?.strict,
        opts?.contractBlock,
        opts?.validationErrors
      ),
    },
  ]
}

/** @deprecated Use buildOllamaRawSingleFileChatMessages */
export function buildOllamaSingleFileChatMessages(
  path: string,
  objective: string,
  blueprint: DynamicAppBlueprint,
  _planBlock?: string
): Array<{ role: 'system' | 'user'; content: string }> {
  return buildOllamaRawSingleFileChatMessages(path, objective, blueprint)
}

export function looksLikeBundleJsonResponse(raw: string): boolean {
  const t = raw.trim()
  if (/^\{\s*"files"\s*:/i.test(t)) return true
  if (/^\{\s*'files'\s*:/i.test(t)) return true
  const head = t.slice(0, 500)
  if (/"files"\s*:\s*\[/.test(head)) {
    return /"path"\s*:/.test(head) || /"content"\s*:/.test(head)
  }
  return false
}

export function stripSafeOllamaRawPrologue(raw: string, path: string): string {
  if (looksLikeBundleJsonResponse(raw)) return raw.trim()
  let t = raw.trim()
  t = t.replace(
    /^(?:here(?:'s| is)|below is|sure,?|on \{)[^\n]*\n+/i,
    ''
  )
  return extractOllamaRawSingleFileContent(t, path)
}

export function extractOllamaRawSingleFileContent(raw: string, path: string): string {
  let content = stripMarkdownFences(raw.trim())
  const ext = path.split('.').pop()?.toLowerCase()
  if (ext) {
    const fenced = content.match(
      new RegExp(
        `^\`\`\`(?:${ext}|tsx|jsx|typescript|ts|javascript|js|css)?\\s*\\n?([\\s\\S]*?)\\n?\`\`\`\\s*$`,
        'i'
      )
    )
    if (fenced?.[1]) content = fenced[1].trim()
  }
  return content
}

export function validateOllamaRawFileContent(
  path: string,
  raw: string,
  objective: string
): { ok: boolean; content: string; errors: string[] } {
  if (looksLikeBundleJsonResponse(raw)) {
    return {
      ok: false,
      content: raw.trim(),
      errors: [OLLAMA_RAW_MODE_RETURNED_BUNDLE],
    }
  }

  let content = normalizeAppEntrySourceIfNeeded(
    path,
    stripSafeOllamaRawPrologue(raw, path)
  )
  if (!content.trim()) {
    return { ok: false, content, errors: [SINGLE_FILE_PARSE_FAILED, 'empty_file_content'] }
  }

  if (looksLikeBundleJsonResponse(content)) {
    return {
      ok: false,
      content,
      errors: [OLLAMA_RAW_MODE_RETURNED_BUNDLE],
    }
  }

  if (isAppEntryFile(path)) {
    const v = validateAppEntryTsxFullContent(path, content)
    if (!v.ok) {
      return { ok: false, content: v.content, errors: [SINGLE_FILE_PARSE_FAILED, ...v.errors] }
    }
    return { ok: true, content: v.content, errors: [] }
  }

  if (isStylesheetPath(path)) {
    const prep = validateAndRepairStylesheetContent(content)
    if (!prep.ok) {
      const detail = prep.issues.map((i) => i.message).join('; ')
      return {
        ok: false,
        content: prep.content,
        errors: detail
          ? [SINGLE_FILE_PARSE_FAILED, ...prep.issues.map((i) => i.message)]
          : [SINGLE_FILE_PARSE_FAILED],
      }
    }
    const errors: string[] = []
    if (prep.repaired && prep.repairSteps.length) {
      errors.push(`css_repaired:${prep.repairSteps.join(',')}`)
    }
    return { ok: true, content: prep.content, errors }
  }

  if (isTsxPath(path) || /\.(tsx|jsx)$/i.test(path)) {
    const parsed = parseTsxOfficial(path, content)
    if (!parsed.ok) {
      return {
        ok: false,
        content,
        errors: [SINGLE_FILE_PARSE_FAILED, parsed.summary || 'tsx_parse_error'],
      }
    }
    if (!/\bexport\b/.test(content) && !/\bimport\b/.test(content)) {
      return {
        ok: false,
        content,
        errors: [SINGLE_FILE_PARSE_FAILED, 'missing_export_or_import'],
      }
    }
    const v = validateRawFileContent(path, content, objective)
    if (!v.ok) {
      return { ok: false, content, errors: [SINGLE_FILE_PARSE_FAILED, ...v.errors] }
    }
    return v
  }

  if (/\.(ts|js)$/i.test(path)) {
    const parsed = parseTsxOfficial(path, content)
    if (!parsed.ok) {
      return {
        ok: false,
        content,
        errors: [SINGLE_FILE_PARSE_FAILED, parsed.summary || 'typescript_parse_error'],
      }
    }
    return { ok: true, content, errors: [] }
  }

  const generic = validateRawFileContent(path, content, objective)
  if (!generic.ok) {
    return { ok: false, content, errors: [SINGLE_FILE_PARSE_FAILED, ...generic.errors] }
  }
  return generic
}
