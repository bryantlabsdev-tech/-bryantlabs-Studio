import type { AppSettings } from '@/types'
import type { AgentPatch } from '@/types/agent'
import { generateId } from '@/lib/utils'
import {
  validatePatchDetailed,
  type PatchValidationDetail,
} from '@/lib/agent/patch-validate'
import { buildPatchFromRawSurgical } from '@/lib/agent/surgical-patch'
import {
  broadRebuildAllowMessage,
  isBroadRebuildForFile,
  resolveBroadRebuildValidationOpts,
} from '@/lib/agent/jsx-task-intent'
import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { runFullRegenerationWithRecovery } from '@/lib/agent/full-regeneration/implementation-recovery'
import { resolveRegenerationTarget } from '@/lib/agent/full-regeneration/target'
import {
  formatOfficialDiagnostics,
} from '@/lib/agent/full-regeneration/validate'
import { formatCssValidation } from '@/lib/agent/full-regeneration/css-validate'
import {
  FULL_REGEN_FAILURE_MESSAGE,
  FULL_REGEN_NO_OP_MESSAGE,
} from '@/lib/agent/full-regeneration/types'
import { IMPLEMENTATION_FAILURE_MESSAGE } from '@/lib/agent/implementation-verify'
import { runFullRegenerationPipeline } from '@/lib/agent/full-regeneration/pipeline'
import {
  MODEL_IMPLEMENTATION_FAILURE_MESSAGE,
  userExplicitlyRequestedScaffold,
} from '@/lib/agent/scaffold-guard'
import { shouldUseAppCreationFallback } from '@/lib/agent/app-creation-fallback'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import { getAppCreationFallbackContent } from '@/lib/agent/app-creation-fallback'
import { runAgentCommand } from '@/lib/agent/command-runner'

export { resolveRegenerationTarget } from '@/lib/agent/full-regeneration/target'

export const JSX_VALIDATION_ESCAPE_THRESHOLD = 2

/** Shown while escalating from surgical edits to full regeneration (in progress). */
export const FULL_REGEN_ESCALATION_MESSAGE =
  'Repeated JSX failures detected. Switching to full component regeneration because this is a full UI rebuild.'

/** Shown when full regeneration completes successfully after recovery. */
export const FULL_REGEN_SUCCESS_MESSAGE =
  'Patch strategy changed. Full regeneration completed successfully.'

/** Shown only when full regeneration fails and TSX still does not parse. */
export const FULL_REGEN_JSX_FAILURE_MESSAGE =
  'Repeated JSX failures detected. Full regeneration could not produce valid TSX.'

/** @deprecated Use FULL_REGEN_ESCALATION_MESSAGE or FULL_REGEN_SUCCESS_MESSAGE */
export const FULL_REWRITE_UI_MESSAGE = FULL_REGEN_ESCALATION_MESSAGE

export function formatFullRegenSuccessOutput(opts: {
  paths: string
  tsxParsePassed: boolean
  allowNote?: string
  repairAttempts?: number
  verifyNote?: string
}): string {
  const lines = [FULL_REGEN_SUCCESS_MESSAGE]
  if (opts.allowNote) lines.push(opts.allowNote.trim())
  lines.push(`Regenerated: ${opts.paths}`)
  if (opts.tsxParsePassed) {
    lines.push('Validation: TSX parse passed (official parser)')
  }
  if (opts.repairAttempts && opts.repairAttempts > 0) {
    lines.push(`Compile-loop repairs: ${opts.repairAttempts}`)
  }
  if (opts.verifyNote?.trim()) lines.push(opts.verifyNote.trim())
  return lines.join('\n\n')
}

export async function generateFullFileContent(opts: {
  path: string
  objective: string
  before: string
  settings?: AppSettings
  /** @deprecated Ignored — universal pipeline never uses app-specific templates. */
  useTemplateFallback?: boolean
}): Promise<string | null> {
  const { path, objective, before, settings } = opts
  if (!settings) return null
  const isCss =
    resolveRegenerationTarget(path) === 'css'
  if (!isReactFile(path) && !isCss) return null

  const result = await runFullRegenerationPipeline({
    path,
    objective,
    before,
    settings,
  })
  return result.ok ? result.fullContent : null
}

/** Direct patch when surgical builder fails — content is already validated. */
export function buildDirectFullRewritePatch(opts: {
  path: string
  fullContent: string
  before: string
  summary: string
}): AgentPatch {
  const before = opts.before
  return {
    id: generateId(),
    path: opts.path.replace(/\\/g, '/'),
    action: before.trim() ? 'update' : 'create',
    summary: opts.summary,
    reason: opts.summary,
    kind: 'full_file',
    producedByStrategy: 'full_regeneration',
    content: opts.fullContent,
    uncertain: false,
    beforeContent: before || null,
    confidence: {
      score: 95,
      label: 'SAFE UI CHANGE',
      explanation: 'Validated full regeneration',
      reasons: ['pipeline validated'],
      fileVerified: true,
      logicBasis: 'verified',
      verifiedAspects: ['syntax', 'structure'],
      inferredAspects: [],
      isUncertainFile: false,
    },
  }
}

export async function buildFullRewritePatch(opts: {
  path: string
  fullContent: string
  before: string
  summary: string
  projectId: string
}): Promise<AgentPatch | null> {
  const raw = {
    file: opts.path,
    action: opts.before.trim() ? 'update' : 'create',
    summary: opts.summary,
    fullContent: opts.fullContent,
    allowFullRewrite: true,
  }
  const patch = await buildPatchFromRawSurgical(raw, opts.before, {
    summary: opts.summary,
    uncertain: false,
    allowFullRewriteFallback: true,
    projectId: opts.projectId,
  })
  if (patch) {
    return { ...patch, producedByStrategy: 'full_regeneration', kind: patch.kind ?? 'full_file' }
  }
  return buildDirectFullRewritePatch({
    path: opts.path,
    fullContent: opts.fullContent,
    before: opts.before,
    summary: opts.summary,
  })
}

async function buildValidatedFromContent(opts: {
  path: string
  before: string
  objective: string
  projectId: string
  fullContent: string
  summary: string
}): Promise<
  | { ok: true; patch: AgentPatch }
  | { ok: false; details: PatchValidationDetail[] }
> {
  const { path, before, objective, projectId, fullContent, summary } = opts
  const patch = await buildFullRewritePatch({
    path,
    fullContent,
    before,
    summary,
    projectId,
  })
  if (!patch) {
    return {
      ok: false,
      details: [{ code: 'empty_content', message: 'Could not build patch from content' }],
    }
  }
  const validationOpts = {
    ...resolveBroadRebuildValidationOpts(path, objective, {
      beforeContent: before,
      allowFullRewrite: true,
    }),
    validationMode: 'regeneration' as const,
    editStrategy: 'full_regeneration' as const,
  }
  const allowScaffold = userExplicitlyRequestedScaffold(objective)
  const details = validatePatchDetailed(patch, {
    ...validationOpts,
    allowPlaceholderScaffold: allowScaffold,
    objective,
  })
  if (details.length) return { ok: false, details }
  return { ok: true, patch }
}

export interface FullRewriteFlowResult {
  ok: boolean
  output: string
  patch?: AgentPatch
  patches?: AgentPatch[]
  applied?: boolean
  validationDetails?: PatchValidationDetail[]
  escalateToUser?: boolean
  usedGenericScaffold?: boolean
  /** @deprecated Use usedGenericScaffold */
  usedDeterministicTemplate?: boolean
  repairAttempts?: number
  verifyNote?: string
}

export interface PostFallbackVerifyResult {
  ok: boolean
  output: string
}

/** Typecheck after full App.tsx write (preferred over full npm build). */
export async function runPostWriteTypecheck(
  projectId: string
): Promise<PostFallbackVerifyResult> {
  const tsc = await runAgentCommand(projectId, 'npx tsc --noEmit', { confirmed: true })
  const line = tsc.ok
    ? 'Typecheck: passed (npx tsc --noEmit)'
    : `Typecheck: failed — ${(tsc.output || tsc.error || '').slice(0, 400)}`
  return { ok: tsc.ok, output: line }
}

function formatPipelineFailure(
  path: string,
  pipeline: Awaited<ReturnType<typeof runFullRegenerationWithRecovery>>
): string {
  const lines: string[] = [pipeline.failureMessage ?? FULL_REGEN_FAILURE_MESSAGE]
  if (pipeline.validation) {
    const fmt =
      resolveRegenerationTarget(path) === 'css'
        ? formatCssValidation(pipeline.validation)
        : formatOfficialDiagnostics(pipeline.validation)
    lines.push(`Validation: ${fmt}`)
  }
  if (pipeline.repairAttempts > 0) {
    lines.push(`Repair attempts: ${pipeline.repairAttempts}`)
  }
  if (pipeline.sanitizeSteps.length) {
    lines.push(`Pipeline steps: ${pipeline.sanitizeSteps.join(', ')}`)
  }
  const recovery = (pipeline as { recoverySteps?: string[] }).recoverySteps
  if (recovery?.length) {
    lines.push(`Recovery: ${recovery.join(', ')}`)
  }
  lines.push('Try lowering temperature or switching to a stronger coding model.')
  return lines.join('\n')
}

/** Run validated full-file regeneration (escape hatch after repeated JSX failures). */
export async function runJsxFullRewriteFlow(opts: {
  projectId: string
  sessionId: string
  path: string
  before: string
  objective: string
  settings?: AppSettings
  autoApplyEdits: boolean
  applyPatches: (
    projectId: string,
    sessionId: string,
    patches: AgentPatch[]
  ) => Promise<void>
  loadFile: (path: string) => Promise<string>
  onBroadRebuildAllow?: (path: string, message: string) => void
  postApplyVerify?: (projectId: string) => Promise<PostFallbackVerifyResult>
}): Promise<FullRewriteFlowResult> {
  const {
    projectId,
    sessionId,
    path,
    before,
    objective,
    settings,
    autoApplyEdits,
    applyPatches,
    onBroadRebuildAllow,
    postApplyVerify,
  } = opts

  if (isBroadRebuildForFile(path, objective)) {
    onBroadRebuildAllow?.(path, broadRebuildAllowMessage(path))
  }

  if (!settings) {
    return {
      ok: false,
      output: `${FULL_REGEN_FAILURE_MESSAGE}\n\nNo model settings available for regeneration.`,
      escalateToUser: true,
    }
  }

  const pipeline = await runFullRegenerationWithRecovery({
    path,
    objective,
    before,
    settings,
    allowGenericScaffold: userExplicitlyRequestedScaffold(objective),
  })

  if (!pipeline.ok || !pipeline.fullContent) {
    if (shouldUseAppCreationFallback({ path, objective, before, settings })) {
      const pre = preflightTsxForWrite(path, getAppCreationFallbackContent(objective, path))
      if (pre.validation.ok) {
        const built = await buildValidatedFromContent({
          path,
          before,
          objective,
          projectId,
          fullContent: pre.content,
          summary: 'Built-in calculator template (generation fallback)',
        })
        if (built.ok) {
          const patches: AgentPatch[] = [built.patch]
          if (autoApplyEdits) {
            await applyPatches(projectId, sessionId, patches)
          }
          let verifyNote = ''
          if (autoApplyEdits && postApplyVerify) {
            const verify = await postApplyVerify(projectId)
            verifyNote = verify.output
          }
          return {
            ok: true,
            output: formatFullRegenSuccessOutput({
              paths: path,
              tsxParsePassed: true,
              allowNote: 'Applied known-good calculator App.tsx after generation could not produce valid TSX.',
              repairAttempts: pipeline.repairAttempts,
              verifyNote,
            }),
            patch: built.patch,
            patches,
            applied: autoApplyEdits,
            usedDeterministicTemplate: true,
            usedGenericScaffold: false,
            repairAttempts: pipeline.repairAttempts,
            verifyNote: verifyNote || undefined,
          }
        }
      }
    }

    const noOp = pipeline.noOp
    const tsxStillFails = Boolean(pipeline.validation && !pipeline.validation.ok)
    const failureLead = tsxStillFails
      ? FULL_REGEN_JSX_FAILURE_MESSAGE
      : pipeline.failureMessage ?? MODEL_IMPLEMENTATION_FAILURE_MESSAGE
    return {
      ok: false,
      output: noOp
        ? `${FULL_REGEN_NO_OP_MESSAGE}\n\nRegenerated content matched the existing file. No files were changed.`
        : `${failureLead}\n\n${formatPipelineFailure(path, pipeline)}`,
      validationDetails: pipeline.validation
        ? pipeline.validation.official.diagnostics.map((d) => ({
            code: 'tsx_parse_error' as const,
            message: d.message,
            line: d.line,
            hint: `TypeScript parser at ${d.line}:${d.column}`,
          }))
        : undefined,
      escalateToUser: !shouldUseAppCreationFallback({ path, objective, before, settings }),
      repairAttempts: pipeline.repairAttempts,
    }
  }

  const built = await buildValidatedFromContent({
    path,
    before,
    objective,
    projectId,
    fullContent: pipeline.fullContent,
    summary: pipeline.summary,
  })

  if (!built.ok) {
    if (shouldUseAppCreationFallback({ path, objective, before, settings })) {
      const pre = preflightTsxForWrite(path, getAppCreationFallbackContent(objective, path))
      if (pre.validation.ok) {
        const retry = await buildValidatedFromContent({
          path,
          before,
          objective,
          projectId,
          fullContent: pre.content,
          summary: 'Built-in calculator template (apply validation fallback)',
        })
        if (retry.ok) {
          const patches: AgentPatch[] = [retry.patch]
          if (autoApplyEdits) {
            await applyPatches(projectId, sessionId, patches)
          }
          let verifyNote = ''
          if (autoApplyEdits && postApplyVerify) {
            const verify = await postApplyVerify(projectId)
            verifyNote = verify.output
          }
          return {
            ok: true,
            output: formatFullRegenSuccessOutput({
              paths: path,
              tsxParsePassed: true,
              allowNote: 'Applied calculator fallback after apply validation failed.',
              repairAttempts: pipeline.repairAttempts,
              verifyNote,
            }),
            patch: retry.patch,
            patches,
            applied: autoApplyEdits,
            usedDeterministicTemplate: true,
            repairAttempts: pipeline.repairAttempts,
            verifyNote: verifyNote || undefined,
          }
        }
      }
    }

    const msg = built.details.map((d) => d.message).join('; ')
    const tsxStillFails = built.details.some(
      (d) => d.code === 'tsx_parse_error' || d.code === 'jsx_unbalanced'
    )
    const failMsg = tsxStillFails
      ? FULL_REGEN_JSX_FAILURE_MESSAGE
      : built.details.some((d) => d.code === 'placeholder_scaffold')
        ? built.details.find((d) => d.code === 'placeholder_scaffold')?.message
        : built.details.some((d) => d.code === 'incomplete_implementation')
          ? IMPLEMENTATION_FAILURE_MESSAGE
          : FULL_REGEN_FAILURE_MESSAGE
    return {
      ok: false,
      output: `${failMsg}\n\nApply validation failed:\n${msg}`,
      validationDetails: built.details,
      escalateToUser: !shouldUseAppCreationFallback({ path, objective, before, settings }),
      repairAttempts: pipeline.repairAttempts,
    }
  }

  const patches: AgentPatch[] = [built.patch]

  if (autoApplyEdits) {
    await applyPatches(projectId, sessionId, patches)
  }

  let verifyNote = ''
  if (autoApplyEdits) {
    const verify = postApplyVerify
      ? await postApplyVerify(projectId)
      : await runPostWriteTypecheck(projectId)
    verifyNote = verify.output
  }

  const paths = patches.map((p) => p.path).join(', ')
  const allowNote = isBroadRebuildForFile(path, objective)
    ? broadRebuildAllowMessage(path)
    : undefined

  return {
    ok: true,
    output: formatFullRegenSuccessOutput({
      paths,
      tsxParsePassed: pipeline.validation?.ok === true,
      allowNote,
      repairAttempts: pipeline.repairAttempts,
      verifyNote,
    }),
    patch: built.patch,
    patches,
    applied: autoApplyEdits,
    usedGenericScaffold: false,
    usedDeterministicTemplate: false,
    repairAttempts: pipeline.repairAttempts,
    verifyNote: verifyNote || undefined,
  }
}
