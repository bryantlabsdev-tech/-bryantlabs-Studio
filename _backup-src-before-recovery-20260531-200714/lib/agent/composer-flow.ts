import type { AppSettings, ProjectProfile } from '@/types'
import type { AgentPatch, AgentPlan } from '@/types/agent'
import type { ComposerFileActivity, ComposerVerificationResult, ComposerTimelineStatus } from '@/types/composer'
import { generateAgentPlan, PlanPathGroundingError } from '@/lib/agent/plan'
import { generateAgentPatches, PatchGenerationError } from '@/lib/agent/patch'
import { mergeSuggestedCommands } from '@/lib/agent/commands'
import { persistPlan, persistPatches } from '@/store/useAgentStore'
import { useComposerStore } from '@/store/useComposerStore'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { getRelatedFilesForPath } from '@/lib/workspace/related-files'
import { runAgentCommand, suggestVerificationCommands } from '@/lib/agent/command-runner'
import { evaluateCommand } from '@/lib/agent/safe-command-policy'
import {
  hasBlockingErrors,
  parseStructuredDiagnostics,
} from '@/lib/workspace/structured-diagnostics'
import { getActiveAgentExecutionBudget } from '@/store/usePerformanceStore'
import { isElectronDesktop } from '@/lib/platform'
import type { ErrorFixTarget } from '@/lib/agent/error-fix-target'
import { isSubstantiveUserPrompt, logPlannerSkipped } from '@/lib/agent/user-prompt'
import {
  ensureShadowBaseline,
  mergeShadowIntoComposerVerification,
  runUnifiedShadowVerification,
} from '@/lib/agent/shadow-verify'

function fileName(path: string): string {
  return path.split('/').pop() ?? path
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

function shouldCancel(): boolean {
  return useComposerStore.getState().abortController?.signal.aborted ?? false
}

function timeline(id: string, label: string, status: ComposerTimelineStatus, detail?: string) {
  const store = useComposerStore.getState()
  store.touchActivity()
  store.upsertTimelineStep(id, label, status, detail)
}

function reasoning(text: string) {
  useComposerStore.getState().pushReasoning(text)
}

function fileActivity(path: string, reason: string, status: ComposerFileActivity['status']) {
  useComposerStore.getState().upsertFileActivity({
    path,
    fileName: fileName(path),
    reason,
    status,
  })
}

async function revealPatchesProgressively(patches: AgentPatch[]) {
  const store = useComposerStore.getState()
  store.setIsStreaming(true)
  for (const patch of patches) {
    if (shouldCancel()) break
    store.touchActivity()
    fileActivity(patch.path, patch.summary, 'editing')
    timeline(`edit-${fileName(patch.path)}`, `Editing ${fileName(patch.path)}`, 'running')
    store.revealPatch(patch.id)
    await sleep(100)
    timeline(`edit-${fileName(patch.path)}`, `Editing ${fileName(patch.path)}`, 'done', patch.summary)
    fileActivity(patch.path, patch.summary, 'modified')
  }
  store.setIsStreaming(false)
  store.setPendingPatchGeneration(false)
}

export interface ComposerFlowResult {
  sessionId: string
  plan: AgentPlan
  patches: AgentPatch[]
}

export async function executeComposerFlow(
  sessionId: string,
  project: ProjectProfile,
  settings: AppSettings,
  task: string,
  isErrorFix: boolean,
  options?: { skipBegin?: boolean }
): Promise<ComposerFlowResult> {
  if (!isSubstantiveUserPrompt(task)) {
    logPlannerSkipped('empty', task)
    throw new Error('Enter a task description before planning.')
  }

  const store = useComposerStore.getState()
  if (!options?.skipBegin) {
    store.beginComposerRun(task, 'manual')
  }

  const ac = new AbortController()
  store.setAbortController(ac)

  try {
    await ensureShadowBaseline({ projectId: project.id })
    timeline('understanding', 'Understanding request', 'running')
    reasoning('Parsing task and repo context')
    await sleep(80)
    if (shouldCancel()) throw new Error('Cancelled')
    timeline('understanding', 'Understanding request', 'done')

    timeline('reading', 'Reading files', 'running')
    reasoning('Scanning indexed repository')
    await sleep(60)

    timeline('imports', 'Inspecting imports', 'running')
    reasoning('Tracing import graph for related files')

    timeline('planning', 'Planning edits', 'running')
    reasoning('Building implementation plan')

    const composerState = useComposerStore.getState()
    const errorFixTarget: ErrorFixTarget | undefined =
      isErrorFix && composerState.errorFixTargetFile
        ? {
            filePath: composerState.errorFixTargetFile,
            line: composerState.errorFixTargetLine ?? undefined,
          }
        : undefined

    if (errorFixTarget) {
      timeline('target', 'Target file', 'done', errorFixTarget.filePath)
      reasoning(`Error fix — editing only ${errorFixTarget.filePath}`)
      fileActivity(errorFixTarget.filePath, 'Diagnostic error location', 'selected')
    }

    const plan = await generateAgentPlan(
      settings,
      project,
      task,
      isErrorFix,
      errorFixTarget,
      undefined,
      {
        onPlannerParseDiagnostics: (d) => {
          useAgentRunStore.getState().setPlannerParseDiagnostics(d)
        },
        clearPlannerParseDiagnostics: () => {
          useAgentRunStore.getState().clearPlannerParseDiagnostics()
        },
      }
    )
    if (shouldCancel()) throw new Error('Cancelled')

    await persistPlan(sessionId, plan)

    for (const f of plan.filesLikelyChanged.slice(0, 8)) {
      fileActivity(f.path, f.reason, 'selected')
    }

    const primary = plan.filesLikelyChanged[0]?.path
    if (primary) {
      const related = await getRelatedFilesForPath(project.id, primary, 4)
      for (const r of related) {
        fileActivity(r.path, r.reason ?? 'Related import', 'reading')
      }
    }

    timeline('reading', 'Reading files', 'done', `${plan.filesLikelyChanged.length} files`)
    timeline('imports', 'Inspecting imports', 'done')
    timeline('planning', 'Planning edits', 'done', plan.summary.slice(0, 80))

    for (const step of plan.steps.slice(0, 4)) {
      reasoning(step.title)
    }

    if (isErrorFix) {
      timeline('errors', 'Analyzing errors', 'done', 'Error context included')
      reasoning('Fixing reported build/runtime errors')
    }

    timeline('editing', 'Editing files', 'running')
    reasoning('Generating surgical patches')
    store.setPendingPatchGeneration(true)
    store.touchActivity()

    const result = await generateAgentPatches(
      settings,
      project,
      task,
      plan,
      errorFixTarget
    )
    if (shouldCancel()) throw new Error('Cancelled')

    const cmds = mergeSuggestedCommands(result.suggestedCommands, plan, result.patches)
    await persistPatches(sessionId, result.patches, cmds)

    await revealPatchesProgressively(result.patches)
    timeline('editing', 'Editing files', 'done', `${result.patches.length} file(s)`)

    if (result.patches[0]) {
      store.setStreamingPatchId(result.patches[0].id)
    }

    useDesktopStore.getState().openRightPanel('diff')

    store.completeComposerRun(
      `${result.patches.length} file(s) ready — review and accept when ready`
    )
    store.beginPatchReview(result.patches.map((p) => p.id))

    return { sessionId, plan, patches: result.patches }
  } catch (e) {
    if (ac.signal.aborted) {
      store.cancelGeneration()
      throw new Error('Generation cancelled')
    }
    const msg =
      e instanceof PlanPathGroundingError
        ? e.message
        : e instanceof PatchGenerationError
          ? e.message
          : e instanceof Error
            ? e.message
            : 'Composer flow failed'
    store.failComposerRun(msg)
    throw e
  } finally {
    store.setAbortController(null)
  }
}

export async function runComposerVerification(
  projectId: string,
  patches: AgentPatch[]
): Promise<ComposerVerificationResult> {
  const store = useComposerStore.getState()
  store.setPhase('verifying')
  store.setPendingVerification(true)
  store.touchActivity()
  timeline('verifying', 'Verifying build', 'running')
  reasoning('Checking TypeScript and dev server logs')

  try {

  useWorkspaceStore.getState().syncDiagnosticsFromLogs()
  const devLogs = useDesktopStore.getState().devServerLogs
  let diagnostics = parseStructuredDiagnostics(devLogs, 'dev-server')

  const execBudget = getActiveAgentExecutionBudget()
  if (!execBudget.lightVerification && isElectronDesktop()) {
    const hasTs = patches.some((p) => /\.(ts|tsx)$/.test(p.path))
    const cmd = suggestVerificationCommands(hasTs)[0]
    if (cmd) {
      const policy = evaluateCommand(cmd)
      if (policy.tier === 'allowed') {
        reasoning(`Running ${cmd}`)
        const run = await runAgentCommand(projectId, cmd, { confirmed: true, timeoutMs: 60_000 })
        if (run.output) {
          const { enrichDiagnosticsFromCommandOutput } = await import(
            '@/lib/agent/diagnostics/parse-typescript-output'
          )
          diagnostics = enrichDiagnosticsFromCommandOutput(diagnostics, run.output, 'build')
        }
      }
    }
  }

  store.setVerificationIssues(diagnostics)

    const shadow = await runUnifiedShadowVerification({ projectId })
    if (shadow.diff.skipped === false) {
      reasoning(shadow.diff.summary)
    }

    if (!hasBlockingErrors(diagnostics)) {
      timeline('verifying', 'Verifying build', 'done', 'No blocking errors')
      reasoning('Verification passed')
      store.setPendingVerification(false)
      store.setPhase('done')
      return mergeShadowIntoComposerVerification(
        { ok: true, diagnostics, message: 'Verification passed' },
        shadow
      )
    }

    const msg = `${diagnostics.filter((d) => d.severity === 'error').length} error(s) found`
    timeline('verifying', 'Verifying build', 'failed', msg)
    reasoning('Issues detected — review diagnostics')
    store.setPendingVerification(false)
    store.setPhase('review')
    return mergeShadowIntoComposerVerification(
      { ok: false, diagnostics, message: msg },
      shadow
    )
  } finally {
    store.setPendingVerification(false)
  }
}

export function explainPatchChanges(patches: AgentPatch[]): string {
  if (!patches.length) return 'No changes proposed.'
  return patches
    .map((p) => `- **${p.path}**: ${p.summary}${p.confidence ? ` (${p.confidence.score}/100)` : ''}`)
    .join('\n')
}
