import type { AppSettings } from '@/types'
import type { AgentPatch, AgentPlan, PatchGenerationDebug, PatchKind } from '@/types/agent'
import {
  buildSurgicalPatchPromptRules,
  buildPatchFromRawSurgical,
  SURGICAL_PATCH_SCHEMA,
  type RawSurgicalPatchJson,
} from '@/lib/agent/surgical-patch'
import { computeLineDiff } from '@/lib/agent/diff'
import { completeChatForAgent } from '@/lib/agent/agent-ai'
import { buildAssistantSystemPrompt } from '@/lib/assistant-context'
import type { ProjectProfile } from '@/types'
import { extractPatchPayload } from '@/lib/agent/parse'
import { assertPatchSafe, filterEditablePaths, isPathEditable } from '@/lib/agent/safety'
import { db } from '@/db/database'
import { generateId } from '@/lib/utils'
import { AGENT_PATCH_TEMPERATURE } from '@/lib/ollama'
import { scorePatchesConfidence } from '@/lib/agent/confidence'
import {
  getAllowedPatchPaths,
  groundAgentPlan,
  loadIndexedPathCatalog,
  resolveIndexedPath,
  PlanPathGroundingError,
  validatePlanPaths,
  type IndexedPathCatalog,
} from '@/lib/agent/paths'
import {
  filterPatchesToErrorFixTarget,
  filterPatchesToErrorFixTargets,
  getErrorFixAllowedPaths,
  getErrorFixAllowedPathsFromTargets,
  type ErrorFixTarget,
} from '@/lib/agent/error-fix-target'
import {
  buildUserFileScopePromptNote,
  filterPatchesToUserPaths,
  parseUserAllowedPathsFromTask,
  resolveUserScopedPaths,
} from '@/lib/agent/user-file-scope'
import {
  filterPatchesByConstraints,
  type EditConstraintPolicy,
} from '@/lib/agent/edit-constraints'

export class PatchGenerationError extends Error {
  readonly debug: PatchGenerationDebug[]

  constructor(message: string, debug: PatchGenerationDebug[]) {
    super(message)
    this.name = 'PatchGenerationError'
    this.debug = debug
  }
}

export interface PatchGenerationResult {
  patches: AgentPatch[]
  suggestedCommands: string[]
  debug: PatchGenerationDebug[]
}

type RawPatchJson = RawSurgicalPatchJson

const PATCH_FULL_SCHEMA = `[
  {
    "file": "src/path/to/file.tsx",
    "action": "update",
    "summary": "short description",
    "fullContent": "ENTIRE file content — LAST RESORT ONLY",
    "allowFullRewrite": true
  }
]`

export async function loadFileContentFromIndex(
  projectId: string,
  path: string
): Promise<string | null> {
  const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
  const normalized = path.replace(/\\/g, '/')
  const match = files.find(
    (f) => f.path === path || f.path.replace(/\\/g, '/') === normalized
  )
  return match?.content ?? null
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\//, '')
}

function applyFindReplace(
  source: string,
  find: string,
  replace: string
): { ok: boolean; content: string; error?: string } {
  if (!find) return { ok: false, content: source, error: 'find is empty' }
  if (replace === undefined || replace === null) {
    return { ok: false, content: source, error: 'replace is missing' }
  }
  if (!source.includes(find)) {
    return { ok: false, content: source, error: 'find string not found in indexed file content' }
  }
  const count = source.split(find).length - 1
  const content = source.replace(find, replace)
  return {
    ok: true,
    content,
    error: count > 1 ? `find matched ${count} times — replaced first occurrence only` : undefined,
  }
}

function buildPatchPrompt(
  task: string,
  planJson: string,
  allowedPaths: string[],
  mode: 'minimal' | 'full',
  strict: boolean
): string {
  const schema = mode === 'minimal' ? SURGICAL_PATCH_SCHEMA : PATCH_FULL_SCHEMA
  const strictNote = strict
    ? '\n\nRETRY: Previous response was invalid. Return ONLY the JSON array. No markdown. No explanation. Start with [ end with ].'
    : ''

  return `Generate SURGICAL minimal patches for the approved plan.

Task: ${task}

Plan:
${planJson}

Return ONLY valid JSON — a JSON ARRAY at the root (not wrapped in markdown).

Schema:
${schema}
${buildSurgicalPatchPromptRules()}

Rules:
- Use "file" key for path (required)
- action: create | update | delete
- ONLY use these indexed file paths (copy exactly):
${allowedPaths.map((p) => `  - ${p}`).join('\n') || '  (none — cannot patch)'}
- For create: only if path is new; use fullContent only
- Never invent paths unless listed above${strictNote}`
}

async function callPatchModel(
  settings: AppSettings,
  systemContext: string,
  userPrompt: string
): Promise<string> {
  return completeChatForAgent(
    settings,
    [
      {
        role: 'system',
        content: `${systemContext}

You are BryantLabs Agent in SURGICAL PATCH mode.
Modify the smallest possible code region. Avoid full-file rewrites.
Return ONLY valid JSON patch objects. No markdown. No explanations. No prose before or after the JSON.`,
      },
      { role: 'user', content: userPrompt },
    ],
    {
      mode: 'ask-repo',
      temperature: AGENT_PATCH_TEMPERATURE,
      format: 'json',
      requestKind: 'patch',
      multiFile: /files? to change|multiple files/i.test(userPrompt),
    }
  )
}

function rawToNormalized(raw: RawPatchJson): RawPatchJson & { file: string } | null {
  const file = normalizePath(raw.file ?? raw.path ?? '')
  if (!file) return null
  return { ...raw, file }
}

async function validateAndBuildPatch(
  projectId: string,
  raw: RawPatchJson,
  catalog: IndexedPathCatalog,
  allowedPaths: Set<string>,
  validationErrors: string[]
): Promise<AgentPatch | null> {
  const item = rawToNormalized(raw)
  if (!item) {
    validationErrors.push('Patch missing file/path')
    return null
  }

  const resolved = resolveIndexedPath(item.file, catalog)
  if (!resolved.resolvedPath) {
    validationErrors.push(
      `${item.file}: NOT FOUND in repo index — use an indexed path only`
    )
    return null
  }

  if (!allowedPaths.has(resolved.resolvedPath)) {
    validationErrors.push(
      `${item.file}: path not in approved plan (resolved: ${resolved.resolvedPath})`
    )
    return null
  }

  item.file = resolved.resolvedPath
  let validationNote: string | undefined
  if (resolved.pathConfidence === 'INFERRED PATH' && resolved.originalPath) {
    validationNote = `Path resolved: ${resolved.originalPath} → ${resolved.resolvedPath} (${resolved.matchReason})`
  }

  if (!isPathEditable(item.file)) {
    validationErrors.push(`Blocked path: ${item.file}`)
    return null
  }

  const action = (item.action ?? 'update') as AgentPatch['action']
  if (!['create', 'update', 'delete'].includes(action)) {
    validationErrors.push(`${item.file}: invalid action ${item.action}`)
    return null
  }

  assertPatchSafe(item.file)
  const before = await loadFileContentFromIndex(projectId, item.file)

  const summary = item.summary ?? item.reason ?? 'Patch'
  let kind: PatchKind = 'full_file'
  let content = ''
  let find: string | undefined
  let replace: string | undefined
  let uncertain = !!item.uncertain || resolved.pathConfidence === 'INFERRED PATH'

  if (action === 'delete') {
    if (!before) {
      validationErrors.push(`${item.file}: delete but file not in index`)
      return null
    }
    kind = 'delete'
    return {
      id: generateId(),
      path: item.file,
      action,
      summary,
      reason: summary,
      kind,
      content: '',
      uncertain,
      beforeContent: before,
      validationNote,
    }
  }

  if (action === 'create') {
    const full = item.fullContent ?? item.content ?? item.replace ?? ''
    if (!full.trim()) {
      validationErrors.push(`${item.file}: create requires fullContent`)
      return null
    }
    kind = 'create'
    content = full
    return {
      id: generateId(),
      path: item.file,
      action,
      summary,
      reason: summary,
      kind,
      find,
      replace,
      content,
      uncertain,
      beforeContent: null,
      validationNote,
    }
  }

  // update — surgical pipeline (AST → find/replace → line → append → full file last)
  if (!before) {
    validationErrors.push(`${item.file}: update but file not found in repo index`)
    return null
  }

  const surgical = await buildPatchFromRawSurgical(item, before, {
    summary,
    uncertain,
    validationNote,
    allowFullRewriteFallback: item.allowFullRewrite === true,
    projectId,
  })

  if (surgical) {
    return surgical
  }

  const hasFind = item.find != null && String(item.find).length > 0
  const hasFull = (item.fullContent ?? item.content ?? '').trim().length > 0

  if (hasFind) {
    find = String(item.find)
    replace = String(item.replace ?? '')
    if (item.replace === undefined) {
      validationErrors.push(`${item.file}: find provided but replace missing`)
      return null
    }
    const applied = applyFindReplace(before, find, replace)
    if (applied.ok) {
      kind = 'find_replace'
      content = applied.content
      if (applied.error) {
        uncertain = true
        validationNote = applied.error
      }
    } else if (hasFull && item.allowFullRewrite) {
      kind = 'full_file'
      content = item.fullContent ?? item.content ?? ''
      validationNote = `find/replace failed — full rewrite (explicit)`
      uncertain = true
    } else {
      validationErrors.push(`${item.file}: ${applied.error}`)
      return null
    }
  } else if (hasFull && item.allowFullRewrite) {
    kind = 'full_file'
    content = item.fullContent ?? item.content ?? ''
    uncertain = true
    validationNote = 'Full-file rewrite requires allowFullRewrite'
  } else {
    validationErrors.push(
      `${item.file}: needs find+replace, AST target, or allowFullRewrite`
    )
    return null
  }

  if (!content.trim()) {
    validationErrors.push(`${item.file}: resulting content is empty`)
    return null
  }

  const diffLines = computeLineDiff(before, content)

  return {
    id: generateId(),
    path: item.file,
    action,
    summary,
    reason: summary,
    kind,
    find,
    replace,
    content,
    uncertain,
    beforeContent: before,
    validationNote,
    diffLines,
  }
}

async function processRawPatches(
  projectId: string,
  rawList: RawPatchJson[],
  catalog: IndexedPathCatalog,
  allowedPaths: Set<string>,
  validationErrors: string[]
): Promise<AgentPatch[]> {
  const patches: AgentPatch[] = []
  for (const raw of rawList) {
    const patch = await validateAndBuildPatch(
      projectId,
      raw,
      catalog,
      allowedPaths,
      validationErrors
    )
    if (patch) patches.push(patch)
  }
  return patches
}

async function attemptParse(
  projectId: string,
  raw: string,
  catalog: IndexedPathCatalog,
  allowedPaths: Set<string>
): Promise<{
  patches: AgentPatch[]
  parserErrors: string[]
  validationErrors: string[]
  parsedPreview: string
  suggestedCommands: string[]
}> {
  const parserErrors: string[] = []
  const validationErrors: string[] = []

  const parsed = extractPatchPayload(raw)
  parserErrors.push(...parsed.errors)

  let rawList: RawPatchJson[] = []
  let suggestedCommands: string[] = []
  const data = parsed.data as { patches?: unknown[]; suggestedCommands?: string[] } | null

  if (data?.patches && Array.isArray(data.patches)) {
    rawList = data.patches as RawPatchJson[]
    suggestedCommands = data.suggestedCommands ?? []
    if (rawList.length === 0) parserErrors.push('Parsed patch list is empty')
  } else {
    parserErrors.push('No patch array in parsed payload')
  }

  const parsedPreview = JSON.stringify(rawList, null, 2).slice(0, 4000)

  const patches = await processRawPatches(
    projectId,
    rawList,
    catalog,
    allowedPaths,
    validationErrors
  )
  return { patches, parserErrors, validationErrors, parsedPreview, suggestedCommands }
}

async function generateLineRangeFallbackWithRaw(
  settings: AppSettings,
  systemContext: string,
  project: ProjectProfile,
  task: string,
  allowedPaths: string[]
): Promise<{ raw: string; patches: RawPatchJson[] }> {
  const fileContents: { path: string; content: string }[] = []
  for (const path of allowedPaths.slice(0, 3)) {
    const c = await loadFileContentFromIndex(project.id, path)
    if (c) fileContents.push({ path, content: c.slice(0, 6000) })
  }

  const prompt = `Line-range fallback (NOT full file). Task: ${task}

Files:
${JSON.stringify(fileContents, null, 2)}

Return ONLY JSON array with lineStart, lineEnd, replace for the smallest changed region.
${SURGICAL_PATCH_SCHEMA}

Do NOT use fullContent. Use lineStart/lineEnd + replace.

PATHS:
${allowedPaths.map((p) => `- ${p}`).join('\n')}`

  const raw = await callPatchModel(settings, systemContext, prompt)
  const parsed = extractPatchPayload(raw)
  if (parsed.data && Array.isArray((parsed.data as { patches: unknown[] }).patches)) {
    return { raw, patches: (parsed.data as { patches: RawPatchJson[] }).patches }
  }
  return { raw, patches: [] }
}

async function generateFullFileFallbackWithRaw(
  settings: AppSettings,
  systemContext: string,
  project: ProjectProfile,
  task: string,
  allowedPaths: string[]
): Promise<{ raw: string; patches: RawPatchJson[] }> {
  const fileContents: { path: string; content: string }[] = []
  for (const path of allowedPaths.slice(0, 2)) {
    const c = await loadFileContentFromIndex(project.id, path)
    if (c) fileContents.push({ path, content: c.slice(0, 8000) })
  }

  const prompt = `LAST RESORT full-file patches only if line-range is impossible. Task: ${task}

Files:
${JSON.stringify(fileContents, null, 2)}

Return ONLY JSON array:
${PATCH_FULL_SCHEMA}

Each patch MUST set allowFullRewrite: true.

PATHS:
${allowedPaths.map((p) => `- ${p}`).join('\n')}`

  const raw = await callPatchModel(settings, systemContext, prompt)
  const parsed = extractPatchPayload(raw)
  if (parsed.data && Array.isArray((parsed.data as { patches: unknown[] }).patches)) {
    const patches = (parsed.data as { patches: RawPatchJson[] }).patches.map((p) => ({
      ...p,
      allowFullRewrite: true,
    }))
    return { raw, patches }
  }
  return { raw, patches: [] }
}

export async function generateAgentPatches(
  settings: AppSettings,
  project: ProjectProfile,
  task: string,
  plan: AgentPlan,
  errorFixTarget?: ErrorFixTarget,
  opts?: {
    errorFixTargets?: ErrorFixTarget[]
    constraintPolicy?: EditConstraintPolicy
  }
): Promise<PatchGenerationResult> {
  const catalog = await loadIndexedPathCatalog(project.id)
  if (catalog.entries.length === 0) {
    throw new Error('No indexed files — scan repository before generating patches.')
  }

  const { plan: groundedPlan, rejected } = groundAgentPlan(plan, catalog, { strict: true })
  const pathErrors = validatePlanPaths(groundedPlan, catalog)
  if (rejected.length > 0 || pathErrors.length > 0) {
    throw new PlanPathGroundingError(
      `Cannot generate patches: plan contains non-indexed paths. ${[...rejected.map((r) => r.path), ...pathErrors].join(', ')}`,
      rejected,
      catalog.entries.slice(0, 20).map((e) => e.path)
    )
  }

  const userScoped = parseUserAllowedPathsFromTask(task)
  const userResolved = userScoped ? resolveUserScopedPaths(userScoped, catalog) : null

  let allowedPathsList =
    opts?.errorFixTargets && opts.errorFixTargets.length > 0
      ? getErrorFixAllowedPathsFromTargets(opts.errorFixTargets, catalog)
      : errorFixTarget
        ? getErrorFixAllowedPaths(errorFixTarget, catalog)
        : getAllowedPatchPaths(groundedPlan, catalog)

  if (opts?.constraintPolicy?.allowedPaths?.length) {
    allowedPathsList = opts.constraintPolicy.allowedPaths.filter((p) =>
      catalog.pathSet.has(p)
    )
  } else if (userResolved?.length) {
    allowedPathsList = userResolved
  }
  if (allowedPathsList.length === 0) {
    throw new PlanPathGroundingError(
      errorFixTarget
        ? `Error fix target "${errorFixTarget.filePath}" is not in the repo index. Open and save the file, then rescan.`
        : 'No indexed files in approved plan to patch.',
      rejected,
      catalog.entries.slice(0, 20).map((e) => e.path)
    )
  }
  const allowedPaths = new Set(allowedPathsList)

  const systemContext = await buildAssistantSystemPrompt({
    project,
    userQuery: task,
    mode: 'ask-repo',
    includeRepo: true,
  })

  const planJson = JSON.stringify(groundedPlan, null, 2)
  const debugLog: PatchGenerationDebug[] = []
  const allValidationErrors: string[] = []

  let patches: AgentPatch[] = []
  let suggestedCommands: string[] = []
  let lastRaw = ''

  for (let attempt = 1; attempt <= 2; attempt++) {
    const strict = attempt > 1
    const scopeNote = userResolved?.length ? buildUserFileScopePromptNote(userResolved) : ''
    const userPrompt = buildPatchPrompt(
      `${task}${scopeNote}`,
      planJson,
      allowedPathsList,
      'minimal',
      strict
    )
    lastRaw = await callPatchModel(settings, systemContext, userPrompt)

    const result = await attemptParse(project.id, lastRaw, catalog, allowedPaths)
    patches = result.patches
    allValidationErrors.push(...result.validationErrors)
    if (result.suggestedCommands.length) suggestedCommands = result.suggestedCommands

    debugLog.push({
      attempt,
      rawResponse: lastRaw.slice(0, 12000),
      parsedPreview: result.parsedPreview,
      parserErrors: result.parserErrors,
      validationErrors: [...result.validationErrors],
      success: patches.length > 0,
    })

    if (patches.length > 0) break
  }

  if (patches.length === 0) {
    const fallbackPaths = allowedPathsList.slice(0, 3)

    // Attempt 3: line-range fallback
    debugLog.push({
      attempt: 3,
      rawResponse: '(line-range fallback)',
      parsedPreview: `Paths: ${fallbackPaths.join(', ')}`,
      parserErrors: [],
      validationErrors: [],
      success: false,
    })

    const lineFb = await generateLineRangeFallbackWithRaw(
      settings,
      systemContext,
      project,
      task,
      fallbackPaths
    )
    debugLog[debugLog.length - 1]!.rawResponse = lineFb.raw.slice(0, 12000)

    if (lineFb.patches.length > 0) {
      const fbErrors: string[] = []
      patches = await processRawPatches(
        project.id,
        lineFb.patches,
        catalog,
        allowedPaths,
        fbErrors
      )
      allValidationErrors.push(...fbErrors)
      debugLog[debugLog.length - 1]!.parsedPreview = JSON.stringify(lineFb.patches, null, 2).slice(0, 4000)
      debugLog[debugLog.length - 1]!.success = patches.length > 0
      if (!patches.length) debugLog[debugLog.length - 1]!.validationErrors = fbErrors
    }

    // Attempt 4: full-file last resort (requires allowFullRewrite)
    if (patches.length === 0) {
      debugLog.push({
        attempt: 4,
        rawResponse: '(full-file last resort)',
        parsedPreview: `Paths: ${fallbackPaths.join(', ')}`,
        parserErrors: [],
        validationErrors: [],
        success: false,
      })

      const fullFb = await generateFullFileFallbackWithRaw(
        settings,
        systemContext,
        project,
        task,
        fallbackPaths.slice(0, 2)
      )
      debugLog[debugLog.length - 1]!.rawResponse = fullFb.raw.slice(0, 12000)

      if (fullFb.patches.length > 0) {
        const fbErrors: string[] = []
        patches = await processRawPatches(
          project.id,
          fullFb.patches,
          catalog,
          allowedPaths,
          fbErrors
        )
        allValidationErrors.push(...fbErrors)
        debugLog[debugLog.length - 1]!.parsedPreview = JSON.stringify(fullFb.patches, null, 2).slice(0, 4000)
        debugLog[debugLog.length - 1]!.success = patches.length > 0
        if (!patches.length) debugLog[debugLog.length - 1]!.validationErrors = fbErrors
      }
    }
  }

  if (patches.length === 0) {
    const reasons: string[] = []
    const last = debugLog[debugLog.length - 1]
    if (last?.parserErrors.length) reasons.push(`Parser: ${last.parserErrors.join('; ')}`)
    if (allValidationErrors.length) {
      reasons.push(`Validation: ${allValidationErrors.slice(0, 5).join('; ')}`)
    }
    if (lastRaw.trim() && !lastRaw.trim().startsWith('[') && !lastRaw.trim().startsWith('{')) {
      reasons.push('Model returned prose instead of JSON')
    }
    if (!lastRaw.trim()) reasons.push('Empty response from model')

    throw new PatchGenerationError(
      reasons.length ? reasons.join('\n') : 'No valid patches after parse, validation, and fallback',
      debugLog
    )
  }

  if (userResolved?.length) {
    const pre = filterPatchesToUserPaths(patches, userResolved, () => false)
    const allowMismatch =
      pre.blocked.length > 0 &&
      typeof window !== 'undefined' &&
      window.confirm(
        `AI proposed edits outside your allowed files:\n${pre.blocked.join('\n')}\n\nAllowed only:\n${userResolved.join('\n')}\n\nApply anyway?`
      )
    const { patches: kept, blocked } = filterPatchesToUserPaths(
      patches,
      userResolved,
      () => allowMismatch
    )
    if (blocked.length > 0) {
      allValidationErrors.push(`Blocked edits outside user scope: ${blocked.join(', ')}`)
    }
    patches = kept
    if (patches.length === 0) {
      throw new PatchGenerationError(
        `No patches within allowed files: ${userResolved.join(', ')}`,
        debugLog
      )
    }
  }

  if (opts?.constraintPolicy) {
    const { patches: kept, blocked } = filterPatchesByConstraints(
      patches,
      opts.constraintPolicy
    )
    if (blocked.length > 0) {
      allValidationErrors.push(
        `Blocked edits violating user constraints: ${blocked.join(', ')}`
      )
    }
    patches = kept
  }

  if (opts?.errorFixTargets && opts.errorFixTargets.length > 0) {
    const allowed = opts.errorFixTargets.map((t) => t.filePath.replace(/\\/g, '/'))
    const { patches: kept, blocked, allowedMismatch } = filterPatchesToErrorFixTargets(
      patches,
      allowed,
      () =>
        typeof window !== 'undefined' &&
        window.confirm(
          `AI proposed edits outside the repair batch:\n${blocked.join('\n')}\n\nAllowed: ${allowed.join(', ')}\n\nApply anyway?`
        )
    )
    if (blocked.length > 0 && !allowedMismatch) {
      allValidationErrors.push(
        `Dropped patch(es) outside repair batch: ${blocked.join(', ')}`
      )
    }
    patches = kept
  } else if (errorFixTarget) {
    const targetNorm = errorFixTarget.filePath.replace(/\\/g, '/')
    const { patches: kept, blocked, allowedMismatch } = filterPatchesToErrorFixTarget(
      patches,
      targetNorm,
      () =>
        typeof window !== 'undefined' &&
        window.confirm(
          `AI proposed edits to:\n${blocked.join('\n')}\n\nThe diagnostic targets:\n${targetNorm}\n\nApply patches to other files anyway?`
        )
    )
    if (blocked.length > 0 && !allowedMismatch) {
      allValidationErrors.push(
        `Dropped patch(es) for wrong file(s): ${blocked.join(', ')} — target is ${targetNorm}`
      )
    }
    patches = kept
    if (patches.length === 0) {
      throw new PatchGenerationError(
        `No patches for target file ${targetNorm}. Wrong files were blocked: ${blocked.join(', ')}`,
        debugLog
      )
    }
  }

  const scored = scorePatchesConfidence(patches, groundedPlan)

  return {
    patches: scored,
    suggestedCommands: suggestedCommands.filter(Boolean),
    debug: debugLog,
  }
}

export function getUniquePatchPaths(plan: AgentPlan): string[] {
  const paths = [
    ...plan.filesLikelyChanged.map((f) => f.path),
    ...plan.steps.flatMap((s) => s.files),
  ]
  return filterEditablePaths([...new Set(paths)])
}
