import type { NewProjectPlan } from '@/lib/project-creator/types'
import type {
  CreateBuildAdvancedOptions,
  CreateBuildFlowResult,
  CreateBuildStepId,
  CreateBuildTimelineStep,
} from '@/lib/project-creator/create-build-types'
import { DEFAULT_CREATE_BUILD_OPTIONS } from '@/lib/project-creator/create-build-types'
import { createProjectFromPlan, defaultPreviewUrl } from '@/lib/project-creator/service'
import { saveLastParentFolder } from '@/lib/project-creator/create-build-defaults'
import { parseDevServerUrlFromLog, parseDevServerUrlFromLogs } from '@/lib/dev-server-url'
import { getElectronAPI } from '@/lib/electron/api'
import { useDesktopStore } from '@/store/useDesktopStore'
import { friendlyToolError } from '@/lib/system-tools'
import {
  devServerTimelineOutcome,
  isDevServerStartSuccess,
  resolveDevServerPreviewUrl,
} from '@/lib/project-creator/dev-server-start'
import type { DevServerStartResult } from '@/types/electron'

const STEP_LABELS: Record<CreateBuildStepId, string> = {
  understanding: 'Understanding request',
  confirm: 'Confirm project',
  scaffold: 'Writing scaffold files',
  install: 'Installing dependencies',
  devserver: 'Starting dev server',
  index: 'Indexing repository',
  preview: 'Opening preview',
  agent: 'Planning first build',
  done: 'Ready',
  error: 'Error',
}

function initialTimeline(): CreateBuildTimelineStep[] {
  const ids: CreateBuildStepId[] = [
    'understanding',
    'scaffold',
    'install',
    'devserver',
    'index',
    'preview',
    'agent',
    'done',
  ]
  return ids.map((id) => ({ id, label: STEP_LABELS[id], status: 'pending' as const }))
}

export type CreateBuildProgressCallback = (
  steps: CreateBuildTimelineStep[],
  activeId: CreateBuildStepId,
  detail?: string
) => void

export async function runCreateBuildFlow(
  plan: NewProjectPlan,
  originalRequest: string,
  options: Partial<CreateBuildAdvancedOptions> = {},
  onProgress?: CreateBuildProgressCallback
): Promise<CreateBuildFlowResult> {
  const opts = { ...DEFAULT_CREATE_BUILD_OPTIONS, ...options }
  const steps = initialTimeline()
  let activeId: CreateBuildStepId = 'understanding'

  const push = (id: CreateBuildStepId, status: CreateBuildTimelineStep['status'], detail?: string) => {
    activeId = id
    const idx = steps.findIndex((s) => s.id === id)
    if (idx >= 0) {
      steps[idx] = { ...steps[idx], status, detail }
    }
    for (let i = 0; i < idx; i++) {
      const prev = steps[i].status
      if (prev === 'pending' || prev === 'active') {
        steps[i] = { ...steps[i], status: 'done' }
      }
    }
    onProgress?.([...steps], activeId, detail)
  }

  push('understanding', 'active', originalRequest.slice(0, 120))
  push('understanding', 'done')

  saveLastParentFolder(plan.absolutePath.replace(/[/\\][^/\\]+$/, ''))

  try {
    push('scaffold', 'active')
    const created = await createProjectFromPlan(plan, {
      overwrite: opts.overwrite || plan.isEmptyDir,
      runNpmInstall: false,
      startDevServer: false,
      openPreview: false,
    })
    push('scaffold', 'done', created.absolutePath)

    if (opts.runNpmInstall) {
      push('install', 'active')
      const api = getElectronAPI()
      const install = await api?.runNpmInstall(created.projectId)
      if (!install?.ok) {
        push('install', 'error', friendlyToolError(install?.error))
        throw new Error(friendlyToolError(install?.error ?? 'npm install failed'))
      }
      push('install', 'done')
    } else {
      const i = steps.findIndex((s) => s.id === 'install')
      if (i >= 0) steps[i] = { ...steps[i], status: 'skipped' }
    }

    let previewUrl = defaultPreviewUrl(plan.template)

    if (opts.startDevServer) {
      push('devserver', 'active')
      const api = getElectronAPI()
      const devCmd = plan.devCommand
      const logLines: string[] = []
      const unsub =
        api?.onDevServerLog?.((entry) => {
          logLines.push(entry.line)
          const detected = parseDevServerUrlFromLog(entry.line)
          if (detected) previewUrl = detected
        }) ?? (() => {})

      const start: DevServerStartResult | undefined = await api?.startDevServer(
        created.projectId,
        devCmd
      )
      unsub()

      if (!isDevServerStartSuccess(start)) {
        const msg = friendlyToolError(start?.error ?? 'Dev server failed to start')
        push('devserver', 'error', msg)
        throw new Error(msg)
      }

      const resolved = start!
      previewUrl = resolveDevServerPreviewUrl(resolved, previewUrl)

      await waitForDevServer(resolved.reused ? 500 : 4000)
      const logs = useDesktopStore.getState().devServerLogs.map((l) => l.line)
      const fromLogs = parseDevServerUrlFromLogs([...logLines, ...logs])
      if (fromLogs) previewUrl = fromLogs

      if (previewUrl) useDesktopStore.getState().setPreviewUrl(previewUrl, created.projectId)
      useDesktopStore.getState().setDevServerCommand(resolved.command ?? devCmd)
      const statusPayload = await api?.getDevServerStatus(created.projectId)
      if (statusPayload?.session) {
        useDesktopStore.getState().setDevServerSession(statusPayload.session)
      }
      useDesktopStore.getState().setDevServerStatus(
        statusPayload?.status ?? (resolved.reused ? 'running' : 'starting')
      )

      const { status: devStepStatus, detail: devDetail } = devServerTimelineOutcome(
        resolved,
        previewUrl
      )
      push('devserver', devStepStatus, devDetail)
    } else {
      const i = steps.findIndex((s) => s.id === 'devserver')
      if (i >= 0) steps[i] = { ...steps[i], status: 'skipped' }
      if (previewUrl) useDesktopStore.getState().setPreviewUrl(previewUrl, created.projectId)
    }

    if (opts.autoIndex) {
      push('index', 'active')
      push('index', 'done', `${created.fileCount} files indexed`)
    } else {
      const i = steps.findIndex((s) => s.id === 'index')
      if (i >= 0) steps[i] = { ...steps[i], status: 'skipped' }
    }

    if (opts.openPreview) {
      push('preview', 'active')
      useDesktopStore.getState().setCenterTab('preview')
      push('preview', 'done', previewUrl ?? undefined)
    } else {
      const i = steps.findIndex((s) => s.id === 'preview')
      if (i >= 0) steps[i] = { ...steps[i], status: 'skipped' }
    }

    if (opts.startAgentTask) {
      push('agent', 'active', 'Queuing first build task…')
      push('agent', 'done', 'Ready — opening Agent')
    } else {
      const i = steps.findIndex((s) => s.id === 'agent')
      if (i >= 0) steps[i] = { ...steps[i], status: 'skipped' }
    }

    push('done', 'done', 'Create + Build complete')
    onProgress?.([...steps], 'done')

    return {
      projectId: created.projectId,
      absolutePath: created.absolutePath,
      fileCount: created.fileCount,
      previewUrl,
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Create + Build failed'
    push('error', 'error', msg)
    throw e
  }
}

function waitForDevServer(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
