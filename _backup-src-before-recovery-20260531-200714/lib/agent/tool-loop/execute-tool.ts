import type { AppSettings, ProjectProfile } from '@/types'
import type { AgentPatch } from '@/types/agent'
import type { AgentToolName } from '@/types/tool-loop'
import { readProjectFile } from '@/lib/ide/files'
import { searchRepoIndex } from '@/lib/repo/search'
import { runCodebaseSearch } from '@/lib/agent/retrieval-context'
import { detectTestCommand, runProjectTests } from '@/lib/agent/test-runner'
import { gitDiff, gitStatus } from '@/lib/agent/git-tools'
import { loadIndexedPathCatalog } from '@/lib/agent/paths'
import { isPathEditable } from '@/lib/agent/safety'
import { loadFileContentFromIndex } from '@/lib/agent/patch'
import { buildPatchFromRawSurgical, type RawSurgicalPatchJson } from '@/lib/agent/surgical-patch'
import {
  buildPatchWithFallbacks,
  formatPatchBuildFailureForModel,
  logPatchBuildDecision,
} from '@/lib/agent/surgical-patch-build'
import {
  buildRunCreatedFullContentRetryPrompt,
  enforceRunCreatedComponentEditForm,
  isRunCreatedReactComponent,
  validateRunCreatedFullContent,
} from '@/lib/agent/run-created-component-edit'
import {
  emitEditPolicyDiagnostics,
  enforceAuthoritativeFileEditPolicy,
  persistRunCreatedForRun,
  resolveFileEditPolicy,
} from '@/lib/agent/edit-policy-resolver'
import { buildBroadUiCalculatorFallbackPatch } from '@/lib/agent/broad-ui-edit-fallback'
import { summarizeEditFileArgsForPolicy } from '@/lib/agent/tool-loop/edit-file-args'
import {
  buildCssForceFullContentPrompt,
  formatCssPostEditFailure,
  isStylesheetPath,
} from '@/lib/agent/css-post-edit'
import { prepareCssContentForApply } from '@/lib/agent/full-regeneration/css-repair'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import {
  isPathInRunCreated,
  registerRunCreatedPath,
  syncRunCreatedFiles,
} from '@/lib/agent/run-created-files'
import {
  formatRegenerationValidationFailure,
  resolvePatchValidationMode,
  validatePatchDetailed,
  type PatchValidationDetail,
} from '@/lib/agent/patch-validate'
import {
  buildEditValidationRecoveryMessage,
  EditRetryTracker,
  isJsxRelatedValidationFailure,
  MAX_EDIT_VALIDATION_RETRIES,
  snippetAroundLine,
} from '@/lib/agent/edit-recovery'
import type { EditPolicy } from '@/lib/agent/edit-policy'
import { validationOptsFromPolicy } from '@/lib/agent/edit-policy'
import {
  broadRebuildAllowMessage,
  isBroadRebuildForFile,
  isBroadUiRebuildIntent,
  resolveBroadRebuildValidationOpts,
} from '@/lib/agent/jsx-task-intent'
import {
  JSX_VALIDATION_ESCAPE_THRESHOLD,
  runJsxFullRewriteFlow,
  runPostWriteTypecheck,
} from '@/lib/agent/jsx-full-regeneration'
import {
  buildAppEntryTsxFullContentRetryPrompt,
  validateAppEntryTsxFullContent,
} from '@/lib/agent/app-tsx-full-content'
import { isAppEntryFile } from '@/lib/agent/app-creation-fallback'
import { preflightTsxForWrite } from '@/lib/agent/tsx-preflight'
import { emitFullRewriteStep } from '@/lib/agent/composer-stream'
import {
  bumpPreviewAfterEdits,
  ensureDevServerAndPreview,
} from '@/lib/agent/preview-loop'
import { isLocalDesktopRuntime } from '@/lib/platform'
import {
  analyzeReactFile,
  applyReactSafeMode,
  isTypescriptOnlySurgicalEdit,
  formatReactEditContext,
  isFullRegenerationStrategy,
  isReactFile,
  scorePatchMinimality,
  type EditRetryMode,
} from '@/lib/agent/jsx-edit-strategy'
import {
  canonicalizeEditFileForPatch,
  editFileValidationRetryMessage,
  repairEditFileArgs,
  validateEditFileForm,
} from '@/lib/agent/tool-loop/edit-file-args'
import {
  formatEnhancementRoutingDiagnostic,
  isEnhancementIntent,
} from '@/lib/agent/enhancement-intent'
import { attemptDeterministicTs7006BeforeModel } from '@/lib/agent/diagnostics/deterministic-ts7006-edit'
import { attemptDeterministicTs2322BeforeModel } from '@/lib/agent/diagnostics/deterministic-ts2322-edit'
import {
  parseTargetedRepairContext,
  targetedTs2322FailureSignature,
  isTargetedTs2322Repair,
  requiresTargetedSurgicalOnlyEdit,
  stripTargetedSurgicalEditArgs,
} from '@/lib/agent/targeted-surgical-edit'
import { applyPatchesToRepo, PatchPersistenceError } from '@/lib/agent/apply'
import { runAgentCommandStreaming } from '@/lib/agent/command-runner'
import type { ComposerToolStep } from '@/types/tool-loop'
import { patchLiveStep, appendLiveOutput } from '@/lib/agent/agent-live-stream'
import { evaluateCommand } from '@/lib/agent/safe-command-policy'
import { shouldAutoApplyPatches, shouldAutoRunCommand } from '@/lib/agent/approval-mode'
import type { RunApprovalMode } from '@/types/agent-run'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { formatDiagnosticsForPrompt } from '@/lib/workspace/structured-diagnostics'
import { generateId } from '@/lib/utils'
import { useAppStore } from '@/store/useAppStore'
import {
  OFFLINE_MODE_NPM_MESSAGE,
  shouldSkipNetworkCommand,
} from '@/lib/local-runtime'
import {
  gatherSemanticEditContext,
  getRepoIntelligence,
  planSurgicalEdit,
  normalizeImportsPostEdit,
  touchFileIntel,
  incrementalReindexFiles,
} from '@/lib/agent/repo-intelligence'
import type { AgentWorkingMemory } from '@/lib/agent/repo-intelligence/working-memory'
import { ensureReadSatisfiedForEdit } from '@/lib/agent/read-before-edit-hydrate'
import { hashFileContent } from '@/lib/agent/tool-loop/tool-loop-progression'
import {
  formatSliceDiagnosticsLine,
  sliceFileForCloud,
  type FileSliceDiagnostics,
} from '@/lib/ai/cloud-file-slice'

export interface ToolExecuteResult {
  ok: boolean
  output: string
  patch?: AgentPatch
  applied?: boolean
  /** Pre-apply validation failed — tool loop should retry, not stall */
  validationFailed?: boolean
  validationDetails?: PatchValidationDetail[]
  escalateToUser?: boolean
  /** Set after read_file for progression / duplicate-read guards */
  readContentHash?: string
  /** Full file body (capped) for forced edit_file turns */
  readContentPreview?: string
}

function strArg(args: Record<string, unknown> | undefined, key: string): string {
  const v = args?.[key]
  return typeof v === 'string' ? v.trim() : ''
}

export type ToolStepUpdater = (patch: Partial<ComposerToolStep>) => void

export async function executeAgentTool(opts: {
  tool: AgentToolName
  args?: Record<string, unknown>
  project: ProjectProfile
  sessionId: string
  approvalMode: RunApprovalMode
  autoApplyEdits: boolean
  editRecovery?: EditRetryTracker
  workingMemory?: AgentWorkingMemory
  objective?: string
  editPolicy?: EditPolicy
  settings?: AppSettings
  stepId?: string
  onStepUpdate?: ToolStepUpdater
  onHydrationLog?: (message: string) => void
  /** Slice read_file content for cloud token saver */
  cloudFileSlicing?: boolean
  onFileSlice?: (diagnostics: FileSliceDiagnostics) => void
  /** Paths created on disk during this run — enables full-file edit fallback. */
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: string[]
  /** Plan create_new_files paths (used with placeholder content only). */
  planScheduledCreatePaths?: string[]
}): Promise<ToolExecuteResult> {
  const {
    tool,
    args,
    project,
    sessionId,
    approvalMode,
    autoApplyEdits,
    editRecovery,
    workingMemory,
    objective,
    editPolicy,
    settings,
    stepId,
    onStepUpdate,
    onHydrationLog,
    cloudFileSlicing,
    onFileSlice,
    runCreatedFiles,
    runCreatedFilePaths,
    planScheduledCreatePaths,
  } = opts

  const touch = (patch: Partial<ComposerToolStep>) => {
    if (stepId) patchLiveStep(stepId, patch)
    onStepUpdate?.(patch)
  }
  const projectId = project.id

  if (tool === 'read_file') {
    const path = strArg(args, 'path')
    if (!path) return { ok: false, output: 'Missing path' }
    touch({ status: 'running', summary: `Reading ${path}…` })
    const res = await readProjectFile(projectId, path)
    if (!res.ok || res.content == null) {
      touch({
        status: 'failed',
        summary: `Could not read ${path}`,
        nextHint: 'Try list_dir or grep to find the correct path',
      })
      return { ok: false, output: res.error ?? 'Could not read file' }
    }
    const lines = res.content.split('\n').length
    let fileBody = res.content
    let sliceNote = ''
    if (cloudFileSlicing && objective?.trim()) {
      const sliced = sliceFileForCloud({
        path,
        content: res.content,
        task: objective,
      })
      fileBody = sliced.content
      sliceNote = `\n\n${formatSliceDiagnosticsLine(sliced.diagnostics)}`
      onFileSlice?.(sliced.diagnostics)
    }
    const preview =
      fileBody.length > 6000
        ? fileBody.slice(0, 6000) + '\n…(truncated)'
        : fileBody
    const componentHint = /export\s+default|function\s+\w+/.test(preview)
      ? 'Found component/module content'
      : `Loaded ${lines} lines`
    const readFileEditPolicy = enforceAuthoritativeFileEditPolicy(
      resolveFileEditPolicy({
        path,
        runCreatedFiles,
        runCreatedFilePaths,
        objective,
        beforeContent: res.content,
      }),
      { path, runCreatedFiles, runCreatedFilePaths, objective, beforeContent: res.content }
    )
    const reactCtx = analyzeReactFile(path, res.content)
    const reactNote = reactCtx.isReactFile
      ? `\n\n${formatReactEditContext(path, res.content, { fileEditPolicy: readFileEditPolicy })}`
      : ''
    const semantic = await gatherSemanticEditContext({
      projectId,
      path,
      objective,
    })
    workingMemory?.recordFileRead(path)
    if (runCreatedFiles) {
      registerRunCreatedPath(path, {
        runCreatedFiles,
        runCreatedFilePaths,
        beforeContent: res.content,
        planScheduledCreate: Boolean(
          planScheduledCreatePaths?.some((p) =>
            isPathInRunCreated(path, undefined, [p])
          )
        ),
      })
    }
    const readWhy = workingMemory?.explainStep({
      tool: 'read_file',
      path,
      fileWhy: semantic.why,
    })
    touch({
      status: 'success',
      summary: `Read ${path.split('/').pop()}`,
      body: preview.slice(0, 1200),
      why: readWhy?.why ?? semantic.why,
      nextHint: reactCtx.isReactFile
        ? 'Surgical JSX edit only — small find/replace'
        : 'Ready to edit with surgical find/replace',
    })
    return {
      ok: true,
      readContentHash: hashFileContent(res.content),
      readContentPreview: res.content.slice(0, 14_000),
      output: `Read ${path} (${lines} lines) — ${componentHint}:${reactNote}\n${semantic.promptBlock}\n\n${preview}${sliceNote}`,
    }
  }

  if (tool === 'list_dir') {
    const prefix = strArg(args, 'path').replace(/^\//, '') || ''
    const catalog = await loadIndexedPathCatalog(projectId)
    const paths = catalog.entries
      .map((e) => e.path)
      .filter((p) => !prefix || p.startsWith(prefix))
      .slice(0, 80)
    return {
      ok: true,
      output: paths.length
        ? `Files (${paths.length}):\n${paths.join('\n')}`
        : 'No files found for prefix',
    }
  }

  if (tool === 'grep') {
    const query = strArg(args, 'query') || strArg(args, 'pattern')
    if (!query) return { ok: false, output: 'Missing query' }
    const hits = await searchRepoIndex(projectId, query, 12)
    if (!hits.length) return { ok: true, output: `No matches for "${query}"` }
    const lines = hits.map((h) => {
      const snip = h.snippets?.[0]?.slice(0, 120) ?? h.path
      return `${h.path} (score ${h.score}) — ${snip}`
    })
    return { ok: true, output: `Found ${hits.length} match(es):\n${lines.join('\n')}` }
  }

  if (tool === 'codebase_search') {
    const query = strArg(args, 'query')
    if (!query) return { ok: false, output: 'Missing query' }
    touch({ status: 'running', summary: `Searching codebase for "${query.slice(0, 40)}"…` })
    const { hits, note } = await runCodebaseSearch(projectId, query, 12)
    if (!hits.length) {
      touch({ status: 'success', summary: 'No codebase matches' })
      return { ok: true, output: `${note}\nNo matches for "${query}"` }
    }
    const lines = hits.map(
      (h, i) =>
        `${i + 1}. ${h.path} (${h.source ?? 'search'}, ${h.score.toFixed(1)})${h.snippet ? `\n   ${h.snippet}` : ''}`
    )
    touch({ status: 'success', summary: `Found ${hits.length} relevant file(s)` })
    return {
      ok: true,
      output: `${note}\n\n${lines.join('\n\n')}\n\nUse read_file on the best path before edit_file.`,
    }
  }

  if (tool === 'run_tests') {
    const customCmd = strArg(args, 'command')
    const detected = await detectTestCommand(projectId)
    const command = customCmd || detected.command
    const policy = evaluateCommand(command)
    if (policy.tier === 'blocked') {
      return { ok: false, output: `Test command blocked: ${command}` }
    }
    if (!shouldAutoRunCommand(approvalMode, policy.tier)) {
      return {
        ok: false,
        output: `Tests need approval in ${approvalMode} mode. Command: ${command}`,
      }
    }
    touch({ status: 'running', summary: `Running ${detected.label}…` })
    const summary = await runProjectTests(projectId, {
      command,
      confirmed: true,
    })
    touch({
      status: summary.ok ? 'success' : 'failed',
      summary: summary.ok ? 'Tests passed' : 'Tests failed',
      body: summary.output.slice(0, 800),
    })
    const failBlock =
      summary.failures.length > 0
        ? `\n\nFailures (${summary.failureCount}):\n${summary.failures.join('\n---\n')}`
        : ''
    return {
      ok: summary.ok,
      output: `Command: ${summary.command}\n${summary.output.slice(0, 6000)}${failBlock}`,
      validationFailed: !summary.ok,
    }
  }

  if (tool === 'git_status') {
    touch({ status: 'running', summary: 'git status' })
    const res = await gitStatus(projectId)
    touch({ status: 'success', summary: 'git status' })
    return { ok: res.ok, output: res.output }
  }

  if (tool === 'git_diff') {
    const staged = args?.staged === true
    const pathFilter = strArg(args, 'path')
    touch({ status: 'running', summary: staged ? 'git diff --staged' : 'git diff' })
    const res = await gitDiff(projectId, { staged, path: pathFilter || undefined })
    touch({ status: 'success', summary: 'git diff' })
    return { ok: res.ok, output: res.output.slice(0, 12_000) }
  }

  if (tool === 'read_diagnostics') {
    const diags = useWorkspaceStore.getState().diagnostics
    const errors = diags.filter((d) => d.severity === 'error')
    if (!errors.length) return { ok: true, output: 'No errors in workspace diagnostics' }
    return { ok: true, output: formatDiagnosticsForPrompt(errors, 8) }
  }

  if (tool === 'run_terminal') {
    const command = strArg(args, 'command')
    if (!command) return { ok: false, output: 'Missing command' }
    const settings = useAppStore.getState().settings
    if (shouldSkipNetworkCommand(command, settings)) {
      return { ok: true, output: OFFLINE_MODE_NPM_MESSAGE }
    }
    const policy = evaluateCommand(command)
    if (policy.tier === 'blocked') {
      return { ok: false, output: `Command blocked by policy: ${command}` }
    }
    if (!shouldAutoRunCommand(approvalMode, policy.tier)) {
      return {
        ok: false,
        output: `Command needs approval in ${approvalMode} mode: ${command}`,
      }
    }
    touch({
      status: 'running',
      summary: `Running ${command}`,
      command,
      liveOutput: [],
      nextHint: 'Streaming output…',
    })

    const result = await runAgentCommandStreaming(
      projectId,
      command,
      {
        onChunk: (text) => {
          if (stepId) appendLiveOutput(stepId, text)
          touch({ status: 'running' })
        },
      },
      { confirmed: shouldAutoRunCommand(approvalMode, policy.tier) }
    )

    const out = (result.output ?? '').slice(-3000)
    touch({
      status: result.ok ? 'success' : 'failed',
      summary: result.ok ? `Finished: ${command}` : `Command failed: ${command}`,
      body: out || result.error || '(no output)',
      nextHint: result.ok ? 'Continue to diagnostics or next edit' : 'Fix errors then read_diagnostics',
    })
    return {
      ok: result.ok,
      output: `${result.ok ? 'ok' : 'failed'}\n${out || result.error || '(no output)'}`,
    }
  }

  if (tool === 'edit_file') {
    const path = strArg(args, 'path')
    if (!path) return { ok: false, output: 'Missing path' }
    if (!isPathEditable(path)) return { ok: false, output: `Not editable: ${path}` }

    const before =
      (await loadFileContentFromIndex(projectId, path)) ??
      (await readProjectFile(projectId, path)).content ??
      ''

    editRecovery?.snapshotBeforeEdit(path, before)

    const isEnhancementRepair = isEnhancementIntent(objective)
    const isTargetedRepair =
      isEnhancementRepair ||
      editPolicy?.kind === 'error_fix' ||
      editRecovery?.isTargetedErrorRepairMode() === true ||
      editRecovery?.isFullRegenerationBlocked() === true

    if (isEnhancementRepair && onHydrationLog) {
      onHydrationLog(
        formatEnhancementRoutingDiagnostic({
          enhancementIntent: true,
          broadUiDirectGeneration: false,
        })
      )
    }

    const isNewFile = !before.trim()
    if (editPolicy?.requireReadBeforeEdit && !isNewFile && workingMemory) {
      const readReady = await ensureReadSatisfiedForEdit({
        projectId,
        path,
        workingMemory,
        log: onHydrationLog,
      })
      if (!readReady.ok) {
        const msg =
          readReady.message ??
          `read_file is required before edit_file on ${path}. Call read_file with args.path set to this exact path, then retry the edit.`
        touch({
          status: 'failed',
          summary: 'Read file first',
          nextHint: `read_file → ${path}`,
        })
        return {
          ok: false,
          output: msg,
          validationFailed: true,
        }
      }
    }

    const effectiveStrategy: EditRetryMode =
      editRecovery?.resolveEffectiveStrategy(path, objective ?? '', args ?? {}) ??
      'surgical_replace'

    const runFullRegenerationAttempt = async (
      trigger: string
    ): Promise<ToolExecuteResult | null> => {
      if (!editRecovery || isTargetedRepair) return null
      if (
        editRecovery?.isFullRegenerationBlocked() ||
        /TYPESCRIPT REPAIR|TARGETED PATCH|LINE-TARGETED|FULL FILE REGENERATION IS PROHIBITED|Do NOT use fullContent/i.test(
          objective ?? ''
        )
      ) {
        return null
      }
      if (!editRecovery.shouldOfferFullRewrite(path, objective ?? '')) {
        if (!isFullRegenerationStrategy(editRecovery.getCurrentStrategy(path))) {
          return null
        }
      }
      editRecovery.lockStrategy(path, 'full_regeneration', trigger)
      editRecovery.markFullRewriteAttempted(path)
      emitFullRewriteStep(
        path,
        isBroadRebuildForFile(path, objective ?? '')
          ? broadRebuildAllowMessage(path)
          : undefined
      )
      const isCssRegen = /\.css$/i.test(path)
      touch({
        status: 'running',
        summary: isCssRegen
          ? `Regenerating styles (${path.split('/').pop()})…`
          : `Regenerating ${path.split('/').pop()}…`,
        editStrategy: 'full_regeneration',
        nextHint: isCssRegen
          ? 'Running CSS regeneration (may use chunked sections)…'
          : 'Running full component regeneration…',
      })

      const fr = await runJsxFullRewriteFlow({
        projectId,
        sessionId,
        path,
        before,
        objective: objective ?? '',
        settings,
        autoApplyEdits,
        applyPatches: async (pid, sid, patchList) => {
          await applyPatchesToRepo(pid, sid, patchList, {
            objective: objective ?? '',
            editStrategy: 'full_regeneration',
          })
        },
        loadFile: async (p) => {
          const c =
            (await loadFileContentFromIndex(projectId, p)) ??
            (await readProjectFile(projectId, p)).content ??
            ''
          return c
        },
        postApplyVerify: async (pid) => {
          useWorkspaceStore.getState().syncDiagnosticsFromLogs()
          const errors = useWorkspaceStore
            .getState()
            .diagnostics.filter((d) => d.severity === 'error')
          const lines: string[] = []
          if (errors.length) {
            lines.push(formatDiagnosticsForPrompt(errors, 5))
          } else {
            lines.push('Diagnostics: no blocking errors')
          }
          if (isLocalDesktopRuntime()) {
            const preview = await ensureDevServerAndPreview(pid)
            bumpPreviewAfterEdits(pid)
            lines.push(
              preview.ok
                ? `Preview updated: ${preview.url ?? 'ready'}`
                : `Preview: ${preview.message}`
            )
          }
          const tsc = await runPostWriteTypecheck(pid)
          lines.push(tsc.output)
          return { ok: errors.length === 0 && tsc.ok, output: lines.join('\n') }
        },
      })

      if (fr.ok) {
        editRecovery?.resetFile(path)
        const touched = fr.patches?.map((p) => p.path) ?? [path]
        for (const p of touched) void touchFileIntel(projectId, p, 'edit')
        void incrementalReindexFiles(projectId, touched)
        const chunkedCss = fr.output.includes('chunked CSS regeneration')
        touch({
          status: 'success',
          summary: chunkedCss
            ? `Chunked CSS regeneration — ${path.split('/').pop()}`
            : `Full rewrite applied — ${path.split('/').pop()}`,
          editPreview: { validationStatus: 'passed', region: 'full component' },
          editStrategy: 'full_regeneration',
          body: fr.output.slice(0, 1500),
          nextHint: 'Run read_diagnostics or verify build',
        })
        return {
          ok: true,
          output: fr.output,
          patch: fr.patch,
          applied: fr.applied,
        }
      }

      touch({
        status: 'failed',
        summary: 'Model could not generate valid implementation',
        editStrategy: 'full_regeneration',
        body: fr.output.slice(0, 1500),
        nextHint: 'No files were changed — try a smaller edit or switch model',
      })
      return {
        ok: false,
        output: fr.output,
        validationFailed: true,
        validationDetails: fr.validationDetails,
        escalateToUser: true,
      }
    }

    if (
      !isTargetedRepair &&
      editRecovery?.requiresFullRegenerationExecution(path, objective ?? '')
    ) {
      const fullResult = await runFullRegenerationAttempt('locked strategy')
      if (fullResult) return fullResult
    }

    if (
      editRecovery?.hasAttemptedFullRewrite(path) &&
      isBroadUiRebuildIntent(objective) &&
      (editRecovery.getJsxValidationCount(path) ?? 0) >= JSX_VALIDATION_ESCAPE_THRESHOLD
    ) {
      return {
        ok: false,
        output:
          'Full component regeneration was already attempted for this file and did not succeed. Please fix manually or retry with a different model.',
        escalateToUser: true,
      }
    }

    if (
      editRecovery?.shouldBlockSurgicalRetry(path, objective ?? '') &&
      !editRecovery?.shouldOfferFullRewrite(path, objective ?? '')
    ) {
      touch({
        status: 'failed',
        summary: 'Surgical edits stopped — repeated validation errors',
        nextHint: 'Needs your help',
      })
      return {
        ok: false,
        output: `Repeated validation errors on ${path} — surgical retries stopped. Use a smaller scope, read_file for context, or ask the user.`,
        validationFailed: false,
        escalateToUser: true,
      }
    }

    const retryCount = editRecovery?.getRetryCount(path) ?? 0
    const retryMode = effectiveStrategy
    const strategyLabel = editRecovery?.getStrategyLabel(path) ?? 'Building surgical patch…'
    const broadRebuildActive =
      isTargetedRepair || editPolicy?.kind === 'error_fix'
        ? false
        : editPolicy
          ? editPolicy.allowFullRewriteOnPath(path)
          : isBroadRebuildForFile(path, objective ?? '')

    const intel = await getRepoIntelligence(projectId)
    const semantic = await gatherSemanticEditContext({
      projectId,
      path,
      objective,
      intel,
    })
    const editPlan = planSurgicalEdit({
      path,
      before,
      args: args ?? {},
      retryMode,
      semantic,
      priorFailures: workingMemory?.failedEdits
        .filter((f) => f.path === path.replace(/\\/g, '/'))
        .map((f) => `${f.strategy}: ${f.reason}`),
    })
    const stepExplain = workingMemory?.explainStep({
      tool: 'edit_file',
      path,
      strategy: retryMode,
      fileWhy: semantic.why,
      planWhy: editPlan.why,
    })

    touch({
      status: retryCount > 0 ? 'retrying' : 'running',
      filePath: path,
      editStrategy: retryMode,
      editPreview: {
        region: editPlan.regionLabel,
        validationStatus: 'pending',
      },
      why: stepExplain?.why ?? editPlan.why,
      nextHint: stepExplain?.nextHint ?? strategyLabel,
    })

    const { args: repairedArgs } = repairEditFileArgs(args ?? {})
    const canonicalArgs = canonicalizeEditFileForPatch(repairedArgs, before)

    if (runCreatedFiles) {
      syncRunCreatedFiles(runCreatedFiles, runCreatedFilePaths)
    }

    const normEditPath = normalizeRepoPath(path)
    const planScheduledCreate = normEditPath
      ? Boolean(
          planScheduledCreatePaths?.some((p) => isPathInRunCreated(normEditPath, undefined, [p]))
        )
      : false

    registerRunCreatedPath(path, {
      runCreatedFiles,
      runCreatedFilePaths,
      beforeContent: before,
      planScheduledCreate,
    })
    persistRunCreatedForRun(path, runCreatedFiles)

    const tsDiagnosticCode = objective?.match(/\b(TS\d{4})\b/i)?.[1]

    const fileEditPolicy = enforceAuthoritativeFileEditPolicy(
      resolveFileEditPolicy({
        path,
        runCreatedFiles,
        runCreatedFilePaths,
        isTargetedRepair,
        objective,
        beforeContent: before,
        tsDiagnosticCode,
      }),
      {
        path,
        runCreatedFiles,
        runCreatedFilePaths,
        isTargetedRepair,
        objective,
        beforeContent: before,
        tsDiagnosticCode,
      }
    )
    emitEditPolicyDiagnostics(
      'execute',
      fileEditPolicy,
      onHydrationLog,
      `toolInput ${summarizeEditFileArgsForPolicy(canonicalArgs)} isTargetedRepair=${isTargetedRepair}`,
      { isTargetedRepair, objective }
    )

    const tsCodeFromPolicy =
      fileEditPolicy.reason?.match(/TS\d{4}/)?.[0] ?? tsDiagnosticCode

    const targetedRepairCtx = isTargetedRepair
      ? parseTargetedRepairContext(objective)
      : {}

    if (isTargetedRepair) {
      const deterministicTs2322 = await attemptDeterministicTs2322BeforeModel({
        isTargetedRepair: true,
        path,
        projectId,
        sessionId,
        before,
        objective,
        tsDiagnosticCode: tsCodeFromPolicy,
      })
      if (deterministicTs2322?.tscPassed) {
        editRecovery?.resetFile(path)
        touch({
          status: 'success',
          summary: 'Deterministic TS2322 type fix applied',
          editPreview: { validationStatus: 'passed', region: 'TS2322 auto-repair' },
          body: deterministicTs2322.output.slice(0, 1500),
          nextHint: 'Continue with npm run build',
        })
        return {
          ok: true,
          output: deterministicTs2322.output,
          patch: deterministicTs2322.patch,
          applied: true,
        }
      }

      const deterministicTs7006 = await attemptDeterministicTs7006BeforeModel({
        isTargetedRepair: true,
        path,
        projectId,
        sessionId,
        before,
        objective,
        tsDiagnosticCode: tsCodeFromPolicy,
      })
      if (deterministicTs7006?.tscPassed) {
        editRecovery?.resetFile(path)
        touch({
          status: 'success',
          summary: 'Deterministic TS7006 parameter types applied',
          editPreview: { validationStatus: 'passed', region: 'TS7006 auto-repair' },
          body: deterministicTs7006.output.slice(0, 1500),
          nextHint: 'Continue with npm run build',
        })
        return {
          ok: true,
          output: deterministicTs7006.output,
          patch: deterministicTs7006.patch,
          applied: true,
        }
      }
    }

    const isRunCreatedFile = fileEditPolicy.runCreatedFile
    const runCreatedComponentEdit =
      fileEditPolicy.selectedPolicy === 'fullContentOnly' &&
      isRunCreatedReactComponent(path, isRunCreatedFile)
    const broadUiFullContentEdit =
      fileEditPolicy.broadUiRebuild === true &&
      fileEditPolicy.allowFullContentOnReact &&
      fileEditPolicy.disableSurgicalRestrictions

    const formCheck = validateEditFileForm(canonicalArgs, {
      path,
      isNewFile,
      fileEditPolicy,
    })
    if (!formCheck.ok) {
      const findOnlyCss =
        isStylesheetPath(path) &&
        typeof canonicalArgs.find === 'string' &&
        canonicalArgs.find.trim().length > 0 &&
        !(
          typeof canonicalArgs.replace === 'string' && canonicalArgs.replace.trim().length > 0
        ) &&
        !(
          typeof canonicalArgs.fullContent === 'string' &&
          canonicalArgs.fullContent.trim().length > 0
        )
      if (findOnlyCss) {
        editRecovery?.recordCssFindWithoutReplaceFailure(path)
        if (editRecovery?.shouldForceCssFullContentAfterFindOnly(path)) {
          return {
            ok: false,
            output: buildCssForceFullContentPrompt(path),
            validationFailed: true,
          }
        }
      }

      if (runCreatedComponentEdit) {
        return {
          ok: false,
          output: buildRunCreatedFullContentRetryPrompt({
            path,
            errors: [formCheck.message],
            retryCount,
            strict: retryCount > 0,
          }),
          validationFailed: true,
        }
      }
      if (broadUiFullContentEdit) {
        return {
          ok: false,
          output: editFileValidationRetryMessage(
            formCheck.message,
            undefined,
            fileEditPolicy,
            path,
            onHydrationLog,
            { isTargetedRepair, objective }
          ),
          validationFailed: true,
        }
      }
      const recoveryOutput = buildEditValidationRecoveryMessage({
        path,
        details: [{ code: 'empty_content', message: formCheck.message }],
        retryCount,
        maxRetries: MAX_EDIT_VALIDATION_RETRIES,
        escalated: false,
        beforeContent: before,
        fileEditPolicy,
        objective,
        isTargetedRepair,
      })
      return { ok: false, output: recoveryOutput, validationFailed: true }
    }

    const mustNarrow = editRecovery?.mustNarrowScope(path, canonicalArgs) ?? false
    const lastFindLen = editRecovery?.getLastFindLength(path) ?? 0
    const findLen = typeof canonicalArgs.find === 'string' ? canonicalArgs.find.length : 0
    if (findLen > 0 && !runCreatedComponentEdit) {
      editRecovery?.recordFindLength(path, findLen)
    }

    const modelAllowsFull =
      broadRebuildActive ||
      fileEditPolicy.allowFullContentOnReact ||
      fileEditPolicy.allowFullRewrite === true ||
      (formCheck.args.allowFullRewrite === true &&
        (editPolicy?.kind === 'broad_rebuild' || isBroadUiRebuildIntent(objective)))

    if (broadUiFullContentEdit && formCheck.ok && formCheck.form === 'full_content') {
      formCheck.args.allowFullRewrite = true
    }

    const safe = applyReactSafeMode(path, formCheck.args, before, retryCount, retryMode, {
      mustNarrowScope:
        mustNarrow &&
        !modelAllowsFull &&
        !fileEditPolicy.disableSurgicalRestrictions,
      lastFindLength: lastFindLen,
      allowBroadRewrite:
        fileEditPolicy.disableSurgicalRestrictions ||
        (editPolicy?.allowBroadReactSafeMode(path) ?? broadRebuildActive) ||
        isFullRegenerationStrategy(retryMode),
      runCreatedComponentPolicy: fileEditPolicy.disableSurgicalRestrictions,
      isTargetedTsRepair:
        isTargetedRepair &&
        isTargetedTs2322Repair(objective, tsCodeFromPolicy),
      targetedErrorLine: targetedRepairCtx.line,
    })
    if (safe.blocked) {
      if (/inline style object detected/i.test(safe.blocked)) {
        const fullResult = await runFullRegenerationAttempt('inline style object detected')
        if (fullResult) return fullResult
      }
      const recoveryOutput = broadUiFullContentEdit
        ? editFileValidationRetryMessage(safe.blocked, undefined, fileEditPolicy)
        : buildEditValidationRecoveryMessage({
            path,
            details: [
              {
                code: 'jsx_unbalanced',
                message: safe.blocked,
                hint: 'Follow the retry strategy for this attempt',
              },
            ],
            retryCount,
            maxRetries: MAX_EDIT_VALIDATION_RETRIES,
            escalated: false,
            beforeContent: before,
            fileEditPolicy,
            objective,
            isTargetedRepair,
          })
      touch({
        status: 'retrying',
        body: recoveryOutput.slice(0, 1200),
        nextHint: strategyLabel,
      })
      return {
        ok: false,
        output: recoveryOutput,
        validationFailed: true,
      }
    }

    const safeArgs = safe.args
    let patch: AgentPatch | null = null
    let usedRunCreatedFullReplace = false

    const applyBroadUiCalculatorFallback = async (
      reason: string
    ): Promise<{ ok: true; patch: AgentPatch; output: string } | null> => {
      if (!broadUiFullContentEdit) return null
      const fb = await buildBroadUiCalculatorFallbackPatch({
        path,
        before,
        objective,
        projectId,
        summary: reason,
        settings,
      })
      if (!fb) return null
      touch({
        status: 'running',
        summary: fb.summary,
        editPreview: { region: 'fullContent (emergency template)', validationStatus: 'checking' },
      })
      return {
        ok: true,
        patch: fb.patch,
        output: fb.summary,
      }
    }

    if (runCreatedComponentEdit) {
      const enforced = enforceRunCreatedComponentEditForm(safeArgs, path)
      if (!enforced.ok) {
        touch({
          status: 'retrying',
          summary: 'Run-created component requires fullContent',
          nextHint: 'Return fullContent only',
        })
        return {
          ok: false,
          output: buildRunCreatedFullContentRetryPrompt({
            path,
            errors: [enforced.message],
            retryCount,
            strict: retryCount > 0,
          }),
          validationFailed: true,
        }
      }

      const contentCheck = validateRunCreatedFullContent(path, enforced.fullContent)
      logPatchBuildDecision({
        path,
        isRunCreatedFile: true,
        hasFullContent: true,
        fallbackUsed: 'new_file_full_replace',
      })

      if (!contentCheck.ok) {
        touch({
          status: 'retrying',
          summary: 'Invalid fullContent for run-created component',
          nextHint: 'Fix JSX and resend fullContent',
        })
        return {
          ok: false,
          output: buildRunCreatedFullContentRetryPrompt({
            path,
            errors: contentCheck.errors,
            retryCount,
            strict: true,
          }),
          validationFailed: true,
        }
      }

      touch({
        editPreview: {
          region: 'fullContent (run-created component)',
          validationStatus: 'checking',
        },
        summary: `Validating full file ${path.split('/').pop()}…`,
      })

      patch = await buildPatchFromRawSurgical(
        {
          file: path,
          fullContent: contentCheck.content,
          allowFullRewrite: true,
          summary: strArg(enforced.args, 'summary') || 'Run-created component implementation',
        },
        before,
        {
          summary: strArg(enforced.args, 'summary') || 'Run-created component',
          uncertain: false,
          projectId,
          allowFullRewriteFallback: true,
        }
      )
      usedRunCreatedFullReplace = true

      if (!patch) {
        const fbResult = await applyBroadUiCalculatorFallback(
          'Run-created fullContent patch build failed'
        )
        if (fbResult) {
          patch = fbResult.patch
          usedRunCreatedFullReplace = true
        } else {
          return {
            ok: false,
            output: buildRunCreatedFullContentRetryPrompt({
              path,
              errors: ['Could not build patch from fullContent.'],
              retryCount,
              strict: true,
            }),
            validationFailed: true,
          }
        }
      }
    } else if (
      (broadUiFullContentEdit ||
        (isRunCreatedFile && formCheck.form === 'full_content')) &&
      formCheck.form === 'full_content'
    ) {
      let fullBody = strArg(safeArgs, 'fullContent') || ''
      if (fullBody.trim() && isAppEntryFile(path)) {
        const appValidated = validateAppEntryTsxFullContent(path, fullBody)
        if (!appValidated.ok) {
          return {
            ok: false,
            output: buildAppEntryTsxFullContentRetryPrompt(path, appValidated.errors),
            validationFailed: true,
          }
        }
        fullBody = appValidated.content
      } else if (fullBody.trim() && isReactFile(path)) {
        fullBody = preflightTsxForWrite(path, fullBody).content
      }
      touch({
        editPreview: {
          region: 'fullContent (broad UI rebuild)',
          validationStatus: 'checking',
        },
        summary: `Applying full ${path.split('/').pop()}…`,
      })
      patch = await buildPatchFromRawSurgical(
        {
          file: path,
          fullContent: fullBody,
          allowFullRewrite: true,
          summary: strArg(safeArgs, 'summary') || 'Broad UI rebuild',
        },
        before,
        {
          summary: strArg(safeArgs, 'summary') || 'Broad UI rebuild',
          uncertain: false,
          projectId,
          allowFullRewriteFallback: true,
        }
      )
      usedRunCreatedFullReplace = true
      if (!patch) {
        const fbResult = await applyBroadUiCalculatorFallback(
          'Broad UI fullContent patch build failed'
        )
        if (fbResult) {
          patch = fbResult.patch
        }
      }
    } else {
      let modelFullContent =
        isTargetedRepair
          ? undefined
          : strArg(safeArgs, 'fullContent') || undefined
      if (modelFullContent?.trim() && isReactFile(path)) {
        modelFullContent = preflightTsxForWrite(path, modelFullContent).content
      }

      const raw: RawSurgicalPatchJson & { file: string } = {
        file: path,
        action: before ? 'update' : 'create',
        summary: strArg(safeArgs, 'summary') || 'Agent edit',
        find: strArg(safeArgs, 'find') || undefined,
        replace: strArg(safeArgs, 'replace') || undefined,
        editIntent: strArg(safeArgs, 'editIntent') || strArg(safeArgs, 'summary'),
        targetKind: strArg(safeArgs, 'targetKind') || undefined,
        targetSymbol: strArg(safeArgs, 'targetSymbol') || undefined,
        lineStart: typeof safeArgs.lineStart === 'number' ? safeArgs.lineStart : undefined,
        lineEnd: typeof safeArgs.lineEnd === 'number' ? safeArgs.lineEnd : undefined,
        fullContent:
          isTargetedRepair
            ? undefined
            : isReactFile(path) &&
                !broadRebuildActive &&
                safeArgs.allowFullRewrite !== true &&
                !modelAllowsFull
              ? undefined
              : modelFullContent,
      }

      if (!raw.find && !raw.replace && !raw.fullContent) {
        return {
          ok: false,
          output: 'edit_file requires find+replace or fullContent',
        }
      }

      touch({
        editPreview: {
          region: raw.find?.slice(0, 80) ?? raw.summary ?? path,
          validationStatus: 'checking',
        },
        summary: `Validating ${path.split('/').pop()}…`,
      })

      const buildResult = await buildPatchWithFallbacks(raw, before, {
        summary: raw.summary ?? 'Edit',
        uncertain: false,
        projectId,
        runCreatedFiles,
        runCreatedFilePaths,
      })
      patch = buildResult.patch
      usedRunCreatedFullReplace =
        buildResult.strategy === 'new_file_full_replace' && Boolean(buildResult.isRunCreatedFile)

      if (!patch) {
        const fbResult = await applyBroadUiCalculatorFallback(
          'Surgical patch build failed on broad UI rebuild'
        )
        if (fbResult) {
          patch = fbResult.patch
          usedRunCreatedFullReplace = true
        }

        if (!patch && buildResult.failure) {
          touch({
            status: 'failed',
            nextHint: isStylesheetPath(path)
              ? 'Provide valid CSS fullContent or find+replace'
              : fileEditPolicy.selectedPolicy === 'fullContentOnly' &&
                  !buildResult.failure?.hasFullContent
                ? 'Use fullContent for the entire component file'
                : buildResult.failure?.hasFullContent
                  ? 'Full content was provided but patch build failed — fix syntax and retry'
                  : broadUiFullContentEdit
                  ? 'Use fullContent with allowFullRewrite for App.tsx'
                  : 'Adjust find/replace to match file content',
          })
          return {
            ok: false,
            output: formatPatchBuildFailureForModel(buildResult.failure),
            validationFailed: !isRunCreatedFile,
          }
        }

        if (!patch) {
        const findText =
          typeof canonicalArgs.find === 'string' ? canonicalArgs.find.trim() : ''
        const replaceText =
          typeof canonicalArgs.replace === 'string' ? canonicalArgs.replace.trim() : ''

        const failureKey = `find:${findText.slice(0, 120)}|replace:${replaceText.slice(0, 120)}`
        const keyFailures = editRecovery?.recordPatchBuildFailure(path, failureKey) ?? 1
        const totalFailures = editRecovery?.getPatchBuildFailureTotal(path) ?? keyFailures

        const repeatedKey = keyFailures >= 2
        const reachedLimit = totalFailures >= 2

        if ((repeatedKey || reachedLimit) && editRecovery) {
          const wantsFullContent = /use\s+fullcontent|fullcontent\s+replacement/i.test(
            objective ?? ''
          )
          const broadAllowed = isBroadRebuildForFile(path, objective ?? '')
          const canSwitch = !isTargetedRepair && (broadAllowed || wantsFullContent)

          if (isTargetedRepair && (repeatedKey || reachedLimit)) {
            const msg =
              'Targeted repair: patch did not apply. Use a smaller find+replace on the exact error line — no full file rewrite.'
            touch({ status: 'failed', summary: msg, nextHint: 'Match file text verbatim from read_file' })
            return { ok: false, output: msg, validationFailed: true }
          }

          if (canSwitch) {
            editRecovery.lockStrategy(path, 'full_regeneration', 'patch build failure')
            const msg = 'Repeated patch build failure. Switching strategy.'
            emitFullRewriteStep(path, msg)
            touch({
              status: 'running',
              summary: msg,
              editStrategy: 'full_regeneration',
              nextHint: 'Running full component regeneration…',
            })

            const fr = await runJsxFullRewriteFlow({
              projectId,
              sessionId,
              path,
              before,
              objective: objective ?? '',
              settings,
              autoApplyEdits,
              applyPatches: async (pid, sid, patchList) => {
                await applyPatchesToRepo(pid, sid, patchList, {
                  objective: objective ?? '',
                })
              },
              loadFile: async (p) => {
                const c =
                  (await loadFileContentFromIndex(projectId, p)) ??
                  (await readProjectFile(projectId, p)).content ??
                  ''
                return c
              },
            })

            if (fr.ok) {
              editRecovery.resetFile(path)
              void touchFileIntel(projectId, path, 'edit')
              void incrementalReindexFiles(projectId, [path])
              touch({
                status: 'success',
                summary: 'Patch build failure resolved via full replacement',
                editPreview: { validationStatus: 'passed', region: 'full component' },
                body: fr.output.slice(0, 1500),
                nextHint: 'Preview should update',
              })
              return {
                ok: true,
                output: fr.output,
                patch: fr.patch,
                applied: fr.applied,
              }
            }

            touch({ status: 'failed', summary: msg, nextHint: 'Needs your help' })
            return {
              ok: false,
              output: msg,
              validationFailed: true,
              escalateToUser: true,
              validationDetails: fr.validationDetails,
            }
          }

          const msg = 'Repeated patch build failure. Switching strategy.'
          touch({ status: 'failed', summary: msg, nextHint: 'Needs your help' })
          return {
            ok: false,
            output: msg,
            validationFailed: true,
            escalateToUser: true,
          }
        }

        touch({
          status: 'failed',
          nextHint: 'Adjust find/replace to match file content',
        })
        return { ok: false, output: 'Could not build patch from edit args' }
        }
      }
    }

    if (!patch) {
      return { ok: false, output: 'Could not build patch from edit args' }
    }

    if (isStylesheetPath(path)) {
      const cssPrep = prepareCssContentForApply(patch.content)
      if (cssPrep.repaired) {
        patch = { ...patch, content: cssPrep.content }
      }
      if (!cssPrep.ok) {
        editRecovery?.recordCssValidationFailure(path, cssPrep.issues)
        if (
          editRecovery?.shouldTriggerCssFullRegeneration(path, objective ?? '') &&
          !isTargetedRepair
        ) {
          const escape = await runFullRegenerationAttempt('repeated invalid CSS')
          if (escape) return escape
        }
        touch({
          status: 'failed',
          summary: 'Invalid CSS — not applied',
          nextHint: 'Fix stylesheet syntax',
          body: formatCssPostEditFailure(path, cssPrep).slice(0, 1500),
        })
        return {
          ok: false,
          output: formatCssPostEditFailure(path, cssPrep),
          validationFailed: true,
        }
      }
    }

    const useRegenerationValidation =
      usedRunCreatedFullReplace ||
      isFullRegenerationStrategy(effectiveStrategy) ||
      isFullRegenerationStrategy(editRecovery?.getCurrentStrategy(path)) ||
      patch.kind === 'full_file' ||
      modelAllowsFull ||
      isStylesheetPath(path)

    const findForValidation =
      typeof canonicalArgs.find === 'string' ? canonicalArgs.find : ''
    const replaceForValidation =
      typeof canonicalArgs.replace === 'string' ? canonicalArgs.replace : ''
    const tsOnlyTargetedValidation =
      isTargetedRepair &&
      isTargetedTs2322Repair(objective, tsCodeFromPolicy) &&
      isTypescriptOnlySurgicalEdit(
        findForValidation,
        replaceForValidation,
        targetedRepairCtx.line,
        before
      )

    const validationOpts = useRegenerationValidation
      ? {
          beforeContent: before,
          allowFullRewrite: true,
          allowLargeDiff: true,
          allowMultiJsxRootChange: true,
          validationMode: 'regeneration' as const,
          editStrategy: 'full_regeneration' as const,
        }
      : editPolicy
        ? validationOptsFromPolicy(path, editPolicy, objective ?? '', {
            beforeContent: before,
            allowFullRewrite: modelAllowsFull || safeArgs.allowFullRewrite === true,
            typescriptOnlyValidation: tsOnlyTargetedValidation,
          })
        : resolveBroadRebuildValidationOpts(path, objective, {
            beforeContent: before,
            allowFullRewrite: modelAllowsFull || safeArgs.allowFullRewrite === true,
            typescriptOnlyValidation: tsOnlyTargetedValidation,
          })

    let validationDetails = validatePatchDetailed(
      { ...patch, producedByStrategy: patch.producedByStrategy ?? effectiveStrategy },
      validationOpts
    )
    if (validationDetails.length > 0 && broadUiFullContentEdit) {
      const fbValidated = await applyBroadUiCalculatorFallback(
        'Model edit failed validation — applying calculator template'
      )
      if (fbValidated) {
        patch = fbValidated.patch
        usedRunCreatedFullReplace = true
        validationDetails = validatePatchDetailed(
          { ...patch, producedByStrategy: patch.producedByStrategy ?? effectiveStrategy },
          validationOpts
        )
      }
    }
    if (validationDetails.length > 0) {
      if (runCreatedComponentEdit || usedRunCreatedFullReplace) {
        touch({
          status: 'failed',
          summary: 'Run-created component fullContent invalid',
          nextHint: 'Return only fullContent for entire file',
        })
        return {
          ok: false,
          output: buildRunCreatedFullContentRetryPrompt({
            path,
            errors: validationDetails.map((d) => d.message),
            retryCount,
            strict: true,
          }),
          validationFailed: true,
        }
      }

      workingMemory?.recordValidationFailure(path, validationDetails)
      workingMemory?.recordFailedEdit(
        path,
        retryMode,
        validationDetails.map((d) => d.message).join('; ')
      )
      void touchFileIntel(projectId, path, 'fail')

      if (isJsxRelatedValidationFailure(validationDetails)) {
        editRecovery?.recordJsxValidationFailure(path, validationDetails)
      }
      if (validationDetails.some((d) => d.code === 'css_syntax_error')) {
        const cssIssues = validationDetails
          .filter((d) => d.code === 'css_syntax_error')
          .map((d) => ({
            code: 'json_in_css',
            message: d.message,
            line: d.line,
          }))
        editRecovery?.recordCssValidationFailure(path, cssIssues)
        if (
          editRecovery?.shouldTriggerCssFullRegeneration(path, objective ?? '') &&
          !isTargetedRepair
        ) {
          const escape = await runFullRegenerationAttempt('repeated invalid CSS')
          if (escape) return escape
        }
      }
      editRecovery?.recordRegionFailure(path, canonicalArgs)

      const failureCount = editRecovery
        ? editRecovery.recordValidationFailure(path, retryMode)
        : 1

      if (editRecovery) {
        const escalated = editRecovery.escalateAfterFailure(
          path,
          objective ?? '',
          validationDetails
        )
        if (isFullRegenerationStrategy(escalated) && !isTargetedRepair) {
          const escapeAfterFailure = await runFullRegenerationAttempt('validation escalated')
          if (escapeAfterFailure) return escapeAfterFailure
        }
      }

      const repeatedError =
        editRecovery?.hasRepeatedErrorSignature(path, validationDetails) ?? false
      const blockSurgical =
        editRecovery?.shouldBlockSurgicalRetry(path, objective ?? '') ?? false

      let escalated =
        editRecovery?.hasExceededRetries(path) ??
        failureCount >= MAX_EDIT_VALIDATION_RETRIES

      if ((repeatedError || blockSurgical) && !isBroadUiRebuildIntent(objective)) {
        escalated = true
      }
      if (blockSurgical && isBroadUiRebuildIntent(objective) && editRecovery?.hasAttemptedFullRewrite(path)) {
        escalated = true
      }

      if (escalated && editRecovery) {
        await editRecovery.restoreSnapshot(projectId, path)
      }

      const suggestFullRewrite =
        editRecovery?.shouldOfferFullRewrite(path, objective ?? '') ?? false

      const primaryLine = validationDetails.find((d) => d.line != null)?.line
      const surroundingSnippet =
        primaryLine != null ? snippetAroundLine(before, primaryLine) : undefined

      if (isTargetedRepair) {
        const det2322 = await attemptDeterministicTs2322BeforeModel({
          isTargetedRepair: true,
          path,
          projectId,
          sessionId,
          before,
          objective,
          tsDiagnosticCode: tsCodeFromPolicy,
        })
        if (det2322?.tscPassed) {
          editRecovery?.resetFile(path)
          touch({
            status: 'success',
            summary: 'Deterministic TS2322 repair after validation failure',
            editPreview: { validationStatus: 'passed', region: 'TS2322 auto-repair' },
            body: det2322.output.slice(0, 1500),
          })
          return {
            ok: true,
            output: det2322.output,
            patch: det2322.patch,
            applied: true,
          }
        }

        const detFallback = await attemptDeterministicTs7006BeforeModel({
          isTargetedRepair: true,
          path,
          projectId,
          sessionId,
          before,
          objective,
          tsDiagnosticCode: tsCodeFromPolicy,
        })
        if (detFallback?.tscPassed) {
          editRecovery?.resetFile(path)
          touch({
            status: 'success',
            summary: 'Deterministic TS7006 repair after validation failure',
            editPreview: { validationStatus: 'passed', region: 'TS7006 auto-repair' },
            body: detFallback.output.slice(0, 1500),
          })
          return {
            ok: true,
            output: detFallback.output,
            patch: detFallback.patch,
            applied: true,
          }
        }
      }

      const modeRes = resolvePatchValidationMode(patch, validationOpts)
      const findText = typeof canonicalArgs.find === 'string' ? canonicalArgs.find : undefined
      const replaceText =
        typeof canonicalArgs.replace === 'string' ? canonicalArgs.replace : undefined

      let targetedFindMissCount = 0
      if (
        isTargetedRepair &&
        isTargetedTs2322Repair(objective, tsCodeFromPolicy) &&
        editRecovery
      ) {
        const findTrim = findText?.trim() ?? ''
        const findMatched = findTrim.length > 0 && before.includes(findTrim)
        if (!findMatched) {
          const sig = targetedTs2322FailureSignature(
            objective,
            tsCodeFromPolicy,
            targetedRepairCtx.line
          )
          targetedFindMissCount = editRecovery.recordTargetedFindMiss(path, sig)
        }
      }

      const recoveryOutput =
        modeRes.mode === 'regeneration'
          ? formatRegenerationValidationFailure(path, validationDetails)
          : buildEditValidationRecoveryMessage({
              path,
              details: validationDetails,
              retryCount: failureCount,
              maxRetries: MAX_EDIT_VALIDATION_RETRIES,
              escalated,
              surroundingSnippet,
              beforeContent: before,
              objective,
              suggestFullRewrite: suggestFullRewrite && !escalated && !isTargetedRepair,
              fileEditPolicy,
              isTargetedRepair,
              find: findText,
              replace: replaceText,
              targetedFindMissCount,
            })

      const currentStrategy = editRecovery?.getCurrentStrategy(path) ?? retryMode
      const nextLabel = isFullRegenerationStrategy(currentStrategy)
        ? 'Running full component regeneration…'
        : blockSurgical
          ? 'Stopping surgical retries — use fullContent or ask user'
          : (editRecovery?.getStrategyLabel(path) ?? 'Retrying…')

      if (!escalated && !blockSurgical) {
        touch({
          status: 'retrying',
          editStrategy: currentStrategy,
          editPreview: {
            validationStatus: 'failed',
            region:
              (typeof canonicalArgs.find === 'string' ? canonicalArgs.find.slice(0, 60) : undefined) ??
              path,
          },
          body: recoveryOutput.slice(0, 1500),
          nextHint: nextLabel,
        })
      } else {
        touch({
          status: 'failed',
          editStrategy: currentStrategy,
          editPreview: {
            validationStatus: 'failed',
            region:
              (typeof canonicalArgs.find === 'string' ? canonicalArgs.find.slice(0, 60) : undefined) ??
              path,
          },
          body: recoveryOutput.slice(0, 1500),
          nextHint: 'Needs your help',
        })
      }

      return {
        ok: false,
        output: recoveryOutput,
        validationFailed: !escalated && !blockSurgical,
        validationDetails,
        escalateToUser: escalated || blockSurgical,
      }
    }

    if (editRecovery) editRecovery.resetFile(path)

    const normalizedContent = normalizeImportsPostEdit(patch.content)
    const p =
      normalizedContent !== patch.content
        ? { ...patch, content: normalizedContent }
        : patch
    const minimality = scorePatchMinimality(before, p.content, path)
    const confidence = Math.min(
      95,
      Math.max(p.confidence?.score ?? 60, minimality.score)
    )
    touch({
      editPreview: {
        region:
          runCreatedComponentEdit
            ? 'fullContent'
            : (typeof canonicalArgs.find === 'string' ? canonicalArgs.find.slice(0, 80) : undefined) ??
              p.summary,
        confidence,
        validationStatus: 'passed',
      },
      summary: `Validation passed — ${path.split('/').pop()} (${minimality.changedLines} lines changed)`,
      patchSummary: p.summary,
      nextHint: 'Continue to diagnostics or next file',
    })

    workingMemory?.recordTouch(path)

    if (autoApplyEdits && shouldAutoApplyPatches(approvalMode, confidence, 1)) {
      touch({ status: 'running', summary: `Applying ${path.split('/').pop()}…` })
      try {
        await applyPatchesToRepo(projectId, sessionId, [p], {
          objective: objective ?? '',
          editStrategy: isFullRegenerationStrategy(effectiveStrategy)
            ? effectiveStrategy
            : p.producedByStrategy,
        })
      } catch (e) {
        const msg =
          e instanceof PatchPersistenceError
            ? e.message
            : e instanceof Error
              ? e.message
              : 'Apply failed'
        touch({ status: 'failed', summary: 'Apply failed', body: msg.slice(0, 1200) })
        return { ok: false, output: msg, validationFailed: true, escalateToUser: true }
      }
      void touchFileIntel(projectId, path, 'edit')
      void incrementalReindexFiles(projectId, [path])
      touch({
        status: 'success',
        summary: `Edited ${path.split('/').pop()}`,
        why: stepExplain?.why ?? editPlan.why,
        nextHint: 'Run read_diagnostics or verify build',
      })
      return {
        ok: true,
        output: `Applied edit to ${path}\n\n${semantic.promptBlock.slice(0, 800)}`,
        patch: p,
        applied: true,
      }
    }

    touch({ status: 'success', nextHint: 'Review patch in review bar' })
    return {
      ok: true,
      output: `Prepared patch for ${path} (pending apply)`,
      patch: p,
      applied: false,
    }
  }

  if (tool === 'done') {
    const summary = strArg(args, 'summary')
    if (!summary) return { ok: false, output: 'done requires args.summary' }
    return { ok: true, output: summary }
  }

  // Should not reach here — run-tool-loop resolves aliases before execute
  return {
    ok: false,
    output: `Internal error: unregistered tool "${tool}"`,
  }
}

export function toolStepSummary(tool: AgentToolName, args?: Record<string, unknown>): string {
  switch (tool) {
    case 'read_file':
      return `Read ${strArg(args, 'path') || 'file'}`
    case 'list_dir':
      return `List ${strArg(args, 'path') || '.'}`
    case 'grep':
      return `Search "${strArg(args, 'query') || strArg(args, 'pattern')}"`
    case 'codebase_search':
      return `Codebase search "${strArg(args, 'query')}"`
    case 'run_tests':
      return `Run tests${strArg(args, 'command') ? ` (${strArg(args, 'command')})` : ''}`
    case 'git_status':
      return 'git status'
    case 'git_diff':
      return strArg(args, 'path') ? `git diff ${strArg(args, 'path')}` : 'git diff'
    case 'edit_file':
      return `Edit ${strArg(args, 'path')}`
    case 'run_terminal':
      return `Run ${strArg(args, 'command')}`
    case 'read_diagnostics':
      return 'Check diagnostics'
    case 'done':
      return 'Finish'
    default:
      return tool
  }
}

export function newToolStepId(): string {
  return generateId()
}
