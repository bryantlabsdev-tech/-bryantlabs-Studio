import type { AgentPatch } from '@/types/agent'
import type { AppSettings } from '@/types'
import type { ProjectProfile } from '@/types'
import { executeComposerFlow, runComposerVerification } from '@/lib/agent/composer-flow'
import { isCursorBuildMode } from '@/lib/agent/build-mode'
import { summarizePatchConfidence } from '@/lib/agent/confidence'
import { PlanPathGroundingError } from '@/lib/agent/plan'
import { PatchGenerationError } from '@/lib/agent/patch'
import { parseCreateBuildIntent } from '@/lib/project-creator/intent'
import { runInstantGreenfieldBuild } from '@/lib/project-creator/instant-greenfield'
import type { CreateBuildStepId } from '@/lib/project-creator/create-build-types'
import { useComposerStore } from '@/store/useComposerStore'
import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { CURSOR_LITE_MODE } from '@/config/cursor-lite'

const CREATE_STEP_LABELS: Record<string, string> = {
  understanding: 'Understanding request',
  scaffold: 'Creating project',
  install: 'Installing dependencies',
  devserver: 'Starting preview',
  index: 'Indexing repository',
  preview: 'Opening preview',
  done: 'Project ready',
  error: 'Error',
}

function syncCreateBuildProgress(
  activeId: CreateBuildStepId,
  detail?: string,
  steps?: { id: string; status: string; detail?: string }[]
) {
  const store = useComposerStore.getState()
  if (steps) {
    for (const s of steps) {
      const label = CREATE_STEP_LABELS[s.id] ?? s.id
      const status =
        s.status === 'active'
          ? 'running'
          : s.status === 'done' || s.status === 'warning'
            ? 'done'
            : s.status === 'error'
              ? 'failed'
              : s.status === 'skipped'
                ? 'skipped'
                : 'pending'
      store.upsertTimelineStep(s.id, label, status, s.detail)
    }
  } else {
    const label = CREATE_STEP_LABELS[activeId] ?? activeId
    store.upsertTimelineStep(activeId, label, 'running', detail)
  }
  if (detail) store.pushReasoning(detail)
}

export interface DescribeAndBuildDeps {
  settings: AppSettings
  desktop: boolean
  getProject: () => ProjectProfile | undefined
  getRepoMetaFileCount: () => number | undefined
  createSession: (projectId: string, task: string) => Promise<string>
  addMessage: (role: 'user' | 'assistant', content: string) => Promise<void>
  loadSession: (id: string) => Promise<void>
  applyPatches: (patches: AgentPatch[], options?: { skipConfirm?: boolean }) => Promise<void>
  setBusy: (busy: boolean) => void
  setError: (msg: string | null) => void
  setStatus: (msg: string | null) => void
  setPatchDebug: (debug: import('@/types/agent').PatchGenerationDebug[]) => void
  setPatchErrorDetail: (detail: string | null) => void
  onPatchesReady?: (patches: AgentPatch[]) => void
}

/**
 * Cursor-style flow: describe the app → scaffold if needed → plan → patch → apply → verify.
 */
export async function runDescribeAndBuild(
  task: string,
  isErrorFix: boolean,
  deps: DescribeAndBuildDeps
): Promise<void> {
  const trimmed = task.trim()
  if (!trimmed) return

  const intent =
    !CURSOR_LITE_MODE && !isErrorFix ? parseCreateBuildIntent(trimmed) : null
  const repoCount = deps.getRepoMetaFileCount() ?? 0
  const greenfield =
    !CURSOR_LITE_MODE &&
    !isErrorFix &&
    !!intent &&
    (repoCount === 0 || !deps.getProject())

  if (CURSOR_LITE_MODE && !isErrorFix && repoCount === 0) {
    deps.setError(
      'Link a folder first (Settings tab → Select folder → Rescan index), then describe a change.'
    )
    return
  }

  if (greenfield && !deps.desktop) {
    deps.setError('Building new apps from a description requires the BryantLabs Agent desktop app.')
    return
  }

  deps.setBusy(true)
  deps.setError(null)
  deps.setPatchDebug([])
  deps.setPatchErrorDetail(null)
  deps.setStatus('Building…')

  const composer = useComposerStore.getState()
  composer.beginComposerRun(trimmed, 'manual', greenfield)
  composer.pushReasoning(greenfield ? 'Creating a new project from your description' : 'Updating your project')

  let buildTask = trimmed
  let project = deps.getProject()

  try {
    await deps.addMessage('user', trimmed)

    if (greenfield && intent) {
      syncCreateBuildProgress('understanding', trimmed.slice(0, 120))
      const created = await runInstantGreenfieldBuild(intent, trimmed, (steps, activeId, detail) => {
        syncCreateBuildProgress(activeId, detail, steps)
      })
      buildTask = created.buildTask
      useDesktopStore.getState().setCenterTab('preview')

      project = useAppStore.getState().projects.find((p) => p.id === created.projectId) ?? project
      if (!project) {
        throw new Error('Project was created but is not loaded yet.')
      }

      const meta = useAppStore.getState().repoMetaByProject[created.projectId]
      if (!meta?.fileCount) {
        throw new Error('Project was created but the repository index is empty.')
      }

      await deps.addMessage(
        'assistant',
        `Created **${intent.displayName}** at \`${created.absolutePath}\`${created.previewUrl ? ` — preview ${created.previewUrl}` : ''}. Now implementing your app…`
      )
    }

    if (!project) {
      throw new Error('No active project. Describe what to build to create one automatically.')
    }

    const fileCount = useAppStore.getState().repoMetaByProject[project.id]?.fileCount ?? 0
    if (!fileCount) {
      throw new Error('Repository is not indexed yet. Wait a moment and try again.')
    }

    composer.pushReasoning('Planning and writing code')
    const sessionId = await deps.createSession(project.id, buildTask)
    const result = await executeComposerFlow(
      sessionId,
      project,
      deps.settings,
      buildTask,
      isErrorFix,
      { skipBegin: true }
    )
    await deps.loadSession(sessionId)
    deps.onPatchesReady?.(result.patches)

    const summary = summarizePatchConfidence(result.patches)
    const autopilot = isCursorBuildMode() && result.patches.length > 0

    if (autopilot) {
      useComposerStore.getState().setPhase('applying')
      useComposerStore.getState().upsertTimelineStep('review', 'Applying changes', 'running')
      deps.setStatus('Applying changes…')

      await deps.applyPatches(result.patches, { skipConfirm: summary.minScore >= 45 })

      const verify = await runComposerVerification(project.id, result.patches)
      if (verify.ok) {
        useComposerStore.getState().setPhase('done')
        useComposerStore.getState().upsertTimelineStep('review', 'Build complete', 'done')
        await deps.addMessage(
          'assistant',
          `Built and applied **${result.patches.length}** file change(s). Open **Preview** to see your app.`
        )
        deps.setStatus('Build complete.')
      } else {
        useComposerStore.getState().setPhase('review')
        useComposerStore.getState().completeComposerRun('Applied with verification issues — review diagnostics')
        await deps.addMessage(
          'assistant',
          `Applied changes; verification reported issues:\n${verify.message}`
        )
        deps.setStatus('Review verification issues.')
      }
    } else if (result.patches.length > 0) {
      useComposerStore.getState().completeComposerRun()
      await deps.addMessage(
        'assistant',
        `**${result.patches.length}** edit(s) ready (avg confidence **${summary.averageScore}/100**). Accept to apply.`
      )
      deps.setStatus('Ready for review')
    } else {
      useComposerStore.getState().completeComposerRun('No file changes were proposed')
      await deps.addMessage('assistant', 'No file changes were proposed for this request.')
      deps.setStatus(null)
    }
  } catch (e) {
    const msg =
      e instanceof PlanPathGroundingError
        ? e.message
        : e instanceof PatchGenerationError
          ? e.message
          : e instanceof Error
            ? e.message
            : 'Build failed'

    if (msg !== 'Generation cancelled' && msg !== 'Cancelled') {
      deps.setError(msg)
      useComposerStore.getState().failComposerRun(msg)
    }
    throw e
  } finally {
    deps.setBusy(false)
  }
}
