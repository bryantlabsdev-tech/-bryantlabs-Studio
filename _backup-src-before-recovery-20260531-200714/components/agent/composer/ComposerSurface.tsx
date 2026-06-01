import { useEffect, useMemo, useState } from 'react'
import { Bot } from 'lucide-react'
import type { AgentPatch } from '@/types/agent'
import type { ProjectProfile } from '@/types'
import type { AppSettings } from '@/types'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/TextArea'
import { ComposerTaskInput } from '@/components/agent/composer/ComposerTaskInput'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { ComposerWorkbench } from '@/components/agent/composer/ComposerWorkbench'
import { ComposerConversation } from '@/components/agent/composer/ComposerConversation'
import { useComposerPatchEditor } from '@/hooks/useComposerPatchEditor'
import { usePatchReviewActions } from '@/hooks/usePatchReviewActions'
import { ComposerReviewBar } from '@/components/agent/composer/ComposerReviewBar'
import { AgentCommandsBar } from '@/components/agent/AgentCommandsBar'
import type { PatchGenerationDebug } from '@/types/agent'
import type { AgentSession } from '@/types/agent'
import {
  useComposerStore,
  canUseComposerReview,
  isComposerWorking,
  shouldAutoCompleteComposerReview,
  isComposerStale,
} from '@/store/useComposerStore'
import {
  APPROVAL_MODE_LABELS,
  getAgentApprovalMode,
  setAgentApprovalMode,
  type AgentApprovalMode,
} from '@/lib/agent/approval-mode'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { useAppStore } from '@/store/useAppStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { ComposerAgentLayout } from '@/components/agent/composer/ComposerAgentLayout'
import { useShowRetryDebug } from '@/hooks/useShowRetryDebug'
import { useComposerRunSync } from '@/hooks/useComposerRunSync'
import {
  hasPendingApproval,
  isRunEscalation,
  isReviewApprovalDebugEnabled,
  logReviewApprovalDebug,
} from '@/lib/agent/patch-review'
import { buildPatchLedger } from '@/lib/agent/patch-ledger'
import { filterPatchesForReview } from '@/lib/agent/patch-approval-clear'
import { isActiveAutonomousRun } from '@/lib/agent/run-status-sync'
import {
  activeProviderStatusBadgeLabel,
  getAgentProviderOverride,
  PROVIDER_OVERRIDE_LABELS,
  setAgentProviderOverride,
} from '@/lib/ai/provider-override'
import type { AgentProviderOverride } from '@/types/agent-run'
import { isSubstantiveUserPrompt } from '@/lib/agent/user-prompt'
import { isAgentProfileGoalMissing } from '@/lib/projects'
import { AgentModeToggle } from '@/components/performance/AgentModeToggle'
import { RepoIndexScanBanner } from '@/components/agent/composer/RepoIndexScanBanner'

const TASK_EXAMPLES = [
  'Fix the import error in main.tsx',
  'Add keyboard shortcuts to the editor',
  'Refactor this component to use hooks',
]

export interface ComposerSurfaceProps {
  project: ProjectProfile | undefined
  projectId: string | undefined
  settings: AppSettings
  session: AgentSession | null
  repoMetaFileCount?: number
  desktop: boolean
  repoPath: string | null
  busy: boolean
  error: string | null
  patchDebug: PatchGenerationDebug[]
  patchErrorDetail: string | null
  onNewTask: () => void
  onApplyPatches: (patches: AgentPatch[], options?: { skipConfirm?: boolean }) => Promise<void>
  onApplyOne: (id: string) => Promise<void>
  onClearSessionPatches: () => Promise<void>
  onAddMessage: (role: 'user' | 'assistant', content: string) => Promise<void>
  onCreateSession: (projectId: string, task: string) => Promise<string>
  onLoadSession: (id: string) => Promise<void>
  onRunAgent: (
    task: string,
    isErrorFix: boolean,
    providerOverride: AgentProviderOverride
  ) => Promise<void>
  onOpenInEditor: (path: string) => Promise<void>
  setBusy: (v: boolean) => void
  setError: (msg: string | null) => void
  setStatus: (msg: string | null) => void
  setPatchDebug: (d: PatchGenerationDebug[]) => void
  setPatchErrorDetail: (d: string | null) => void
  taskPrefill?: string | null
  onTaskPrefillConsumed?: () => void
}

export function ComposerSurface(props: ComposerSurfaceProps) {
  const {
    project,
    projectId,
    session,
    repoMetaFileCount,
    desktop,
    repoPath,
    busy,
    error,
    patchDebug,
    patchErrorDetail,
    onNewTask,
    onApplyPatches,
    onApplyOne,
    onClearSessionPatches,
    onAddMessage,
    onRunAgent,
    onOpenInEditor,
    setBusy,
    taskPrefill,
    onTaskPrefillConsumed,
  } = props

  const [taskInput, setTaskInput] = useState('')
  const [errorInput, setErrorInput] = useState('')
  const [fixErrorMode, setFixErrorMode] = useState(false)
  const [approvalMode, setApprovalMode] = useState<AgentApprovalMode>(getAgentApprovalMode)
  const [providerOverride, setProviderOverride] = useState<AgentProviderOverride>(
    getAgentProviderOverride
  )
  const activeRun = useAgentRunStore((s) => s.activeRun)
  const settings = useAppStore((s) => s.settings)
  const setSettings = useAppStore((s) => s.setSettings)
  const providerLockEnabled = settings.providerLockEnabled === true
  const stopRun = useAgentRunStore((s) => s.stopRun)
  const rejectPending = useAgentRunStore((s) => s.rejectPending)
  const rejectedPatchIds = useComposerStore((s) => s.rejectedPatchIds)
  const appliedPatchIds = useComposerStore((s) => s.appliedPatchIds)

  const setBottomPanelOpen = useDesktopStore((s) => s.setBottomPanelOpen)
  const setRightPanelOpen = useDesktopStore((s) => s.setRightPanelOpen)
  const toggleAgentPanel = useDesktopStore((s) => s.toggleAgentPanel)
  const agentPanelOpen = useDesktopStore((s) => s.agentPanelOpen)
  const bottomPanelOpen = useDesktopStore((s) => s.bottomPanelOpen)
  const rightPanelOpen = useDesktopStore((s) => s.rightPanelOpen)
  const { showRetryDebug, toggleRetryDebug } = useShowRetryDebug()
  const agentRunning = isActiveAutonomousRun(activeRun?.status)

  const phase = useComposerStore((s) => s.phase)
  const isStreaming = useComposerStore((s) => s.isStreaming)
  const errorFixTargetFile = useComposerStore((s) => s.errorFixTargetFile)

  useEffect(() => {
    if (!taskPrefill?.trim()) return
    setTaskInput(taskPrefill)
    if (errorFixTargetFile || taskPrefill.includes('Target file')) {
      setFixErrorMode(true)
    }
    onTaskPrefillConsumed?.()
  }, [taskPrefill, onTaskPrefillConsumed, errorFixTargetFile])
  const pendingPatchGeneration = useComposerStore((s) => s.pendingPatchGeneration)
  const pendingVerification = useComposerStore((s) => s.pendingVerification)
  const cancelGeneration = useComposerStore((s) => s.cancelGeneration)
  const completeComposerRun = useComposerStore((s) => s.completeComposerRun)

  const patchLedger = useMemo(
    () =>
      buildPatchLedger({
        sessionPatches: session?.patches ?? [],
        runPatches: activeRun?.patches ?? [],
        appliedIds: appliedPatchIds,
        rejectedIds: rejectedPatchIds,
      }),
    [session?.patches, activeRun?.patches, appliedPatchIds, rejectedPatchIds]
  )
  const patches = useMemo(
    () => filterPatchesForReview(patchLedger.all, appliedPatchIds, rejectedPatchIds),
    [patchLedger.all, appliedPatchIds, rejectedPatchIds]
  )
  useComposerRunSync(patches)
  useComposerPatchEditor(projectId, patches)

  const review = usePatchReviewActions({
    projectId,
    patches,
    onApplyPatches,
    onApplyOne,
    onClearSessionPatches,
    onAddMessage,
    setBusy,
  })

  const composerWorking = useComposerStore((s) => isComposerWorking(s))
  const approvalCtx = {
    activeRun,
    patches,
    rejectedIds: rejectedPatchIds,
    appliedIds: appliedPatchIds,
  }
  const waitingForApproval = hasPendingApproval(approvalCtx)
  const escalationMode = isRunEscalation(approvalCtx)
  const needsUserFooter = waitingForApproval || escalationMode
  const reviewReady = useComposerStore((s) =>
    canUseComposerReview(s, patches.length, busy, { waitingForApproval })
  )

  const footerLabel = useMemo(() => {
    if (agentRunning) return 'Send follow-up…'
    if (busy && composerWorking) return 'Working…'
    if (composerWorking) return 'Working…'
    if (reviewReady) return 'Ready for review'
    if (phase === 'applying') return 'Applying changes…'
    if (phase === 'verifying' || pendingVerification) return 'Verifying…'
    if (phase === 'done') return 'Done'
    if (phase === 'error') return 'Error'
    if (composerWorking) return 'Building…'
    return 'Run Agent'
  }, [busy, composerWorking, reviewReady, phase, pendingVerification, agentRunning])

  useEffect(() => {
    const state = useComposerStore.getState()
    if (shouldAutoCompleteComposerReview(state, patches.length, busy)) {
      completeComposerRun('Patches ready — review in Composer')
      if (patches.length) {
        useComposerStore.getState().beginPatchReview(patches.map((p) => p.id))
      }
    }
  }, [
    patches.length,
    busy,
    phase,
    isStreaming,
    pendingPatchGeneration,
    pendingVerification,
    completeComposerRun,
  ])

  useEffect(() => {
    const id = window.setInterval(() => {
      const state = useComposerStore.getState()
      if (isComposerStale(state)) {
        completeComposerRun('Recovered from stale activity — ready for review')
      }
    }, 8000)
    return () => window.clearInterval(id)
  }, [completeComposerRun])

  useEffect(() => {
    if (!isReviewApprovalDebugEnabled()) return
    logReviewApprovalDebug('composer-surface', {
      waitingForApproval,
      reviewReady,
      phase,
      patchCount: patches.length,
      busy,
      composerWorking,
      runStatus: activeRun?.status,
    })
  }, [
    waitingForApproval,
    reviewReady,
    phase,
    patches.length,
    busy,
    composerWorking,
    activeRun?.status,
  ])

  useEffect(() => {
    if (!needsUserFooter) return
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) {
        return
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        void review.continueRun()
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        rejectPending()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [needsUserFooter, review.continueRun, review.pendingPatches.length, rejectPending])

  async function handleSubmit() {
    const task = fixErrorMode ? errorInput : taskInput
    if (!isSubstantiveUserPrompt(task)) return

    setAgentApprovalMode(approvalMode)
    setAgentProviderOverride(providerOverride)

    if (agentRunning) {
      await onAddMessage('user', task)
      useAgentRunStore.getState().enqueueFollowUp(task)
      if (fixErrorMode) setErrorInput('')
      else setTaskInput('')
      return
    }

    await onRunAgent(task, fixErrorMode, providerOverride)
    setTaskInput('')
    setErrorInput('')
  }

  const mainColumn = (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden gap-1 w-full">
      <RepoIndexScanBanner
        projectId={projectId}
        desktop={desktop}
        repoPath={repoPath}
        indexedCount={repoMetaFileCount}
        taskHint={fixErrorMode ? errorInput : taskInput}
      />
      {project && isAgentProfileGoalMissing(project) && (
        <div className="shrink-0 rounded-md border border-amber-500/25 bg-amber-500/[0.06] px-2.5 py-1.5 text-[11px] text-amber-100/90">
          Add a project goal to improve agent accuracy.{' '}
          <button
            type="button"
            className="underline text-amber-200 hover:text-amber-50"
            onClick={() => useDesktopStore.getState().setCenterTab('settings')}
          >
            Open Project Profile
          </button>
        </div>
      )}
      {errorFixTargetFile && (
        <div className="shrink-0 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-100/90">
          <span className="font-medium text-amber-200">Target file:</span>{' '}
          <code className="font-mono text-[10px] text-amber-50/95">{errorFixTargetFile}</code>
        </div>
      )}
      {!session && (
        <div className="shrink-0 w-full">
          <div className="rounded border border-violet-500/20 bg-violet-500/[0.04] px-2 py-1.5 space-y-1">
            <p className="text-[10px] font-medium leading-snug">
              {repoMetaFileCount
                ? 'Describe a change for this repo'
                : 'Link a folder in Settings, then describe a change'}
            </p>
            {!!repoMetaFileCount && (
              <div className="flex flex-wrap gap-1.5">
                {TASK_EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    className="text-[10px] px-2 py-0.5 rounded-full border border-bl-border/40 bg-bl-surface/40 text-bl-muted hover:text-violet-300 transition-colors"
                    onClick={() => setTaskInput(ex)}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ComposerWorkbench
        patches={patches}
        selectedPatchId={review.selectedPatchId}
        error={error}
        patchDebug={patchDebug}
        patchErrorDetail={patchErrorDetail}
        onSelectPatch={review.selectPatch}
        onOpenInEditor={(path) => void onOpenInEditor(path)}
        onRejectPatch={review.rejectOne}
        onCancel={cancelGeneration}
      />

      <AgentCommandsBar commands={session?.suggestedCommands ?? []} />
    </div>
  )

  const footerColumn = (
    <div className="flex flex-col gap-0 w-full min-h-0">
      <ComposerReviewBar
        patches={patches}
        projectId={projectId}
        busy={busy}
        onApplyAll={() => void review.acceptAll()}
        onApplyOne={(id) => void review.applySelectedById(id)}
        onRejectAll={() => void review.rejectAll()}
        onRejectOne={review.rejectOne}
        onContinueRun={() => void review.continueRun()}
        onRejectRun={rejectPending}
        onOpenDiff={(id) => {
          review.selectPatch(id)
          void onOpenInEditor(patches.find((p) => p.id === id)?.path ?? '')
        }}
      />
      <div className="flex flex-col gap-1 px-2 py-1 w-full border-t border-bl-border/10">
      {desktop && !repoPath && (
        <p className="text-[9px] text-bl-warning shrink-0 leading-snug">
          Link repo folder for terminal & preview.
        </p>
      )}
      {fixErrorMode ? (
        <TextArea
          compact
          label="Paste error"
          value={errorInput}
          onChange={(e) => setErrorInput(e.target.value)}
          rows={2}
          placeholder="Paste build/runtime error…"
        />
      ) : (
        <ComposerTaskInput
          value={taskInput}
          onChange={setTaskInput}
          onSubmit={() => void handleSubmit()}
          onEscape={agentRunning ? stopRun : undefined}
          disabled={(busy && composerWorking && !agentRunning) || (!desktop && !projectId)}
        />
      )}
      <AgentModeToggle compact />
      <div className="flex flex-row gap-1.5 items-center w-full min-h-7">
        <span className="text-[9px] rounded border border-bl-border/35 bg-[#0a0b0f] px-1.5 py-0.5 text-bl-muted">
          {activeProviderStatusBadgeLabel({
            activeProvider: activeRun?.activeProvider ?? activeRun?.resolvedProvider,
            generating: agentRunning,
            resolvedModel: activeRun?.resolvedModel,
            selectedOverride: activeRun?.selectedProviderOverride ?? providerOverride,
            providerLockEnabled,
          })}
        </span>
      </div>
      <div className="flex flex-row gap-1.5 items-center w-full min-h-7">
        <label className="flex items-center gap-1 text-[9px] text-bl-muted shrink-0">
          <span className="uppercase tracking-wide opacity-70 hidden sm:inline">Mode</span>
          <select
            value={approvalMode}
            onChange={(e) => setApprovalMode(e.target.value as AgentApprovalMode)}
            className="rounded border border-bl-border/40 bg-[#0a0b0f] px-1.5 py-0.5 text-[10px] text-bl-text min-w-[92px] h-6"
            title={APPROVAL_MODE_LABELS[approvalMode].description}
          >
            {(Object.keys(APPROVAL_MODE_LABELS) as AgentApprovalMode[]).map((m) => (
              <option key={m} value={m}>
                {APPROVAL_MODE_LABELS[m].title}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 text-[9px] text-bl-muted shrink-0">
          <span className="uppercase tracking-wide opacity-70 hidden sm:inline">Provider</span>
          <select
            value={providerOverride}
            onChange={(e) => {
              const next = e.target.value as AgentProviderOverride
              setProviderOverride(next)
              setAgentProviderOverride(next)
            }}
            className="rounded border border-bl-border/40 bg-[#0a0b0f] px-1.5 py-0.5 text-[10px] text-bl-text min-w-[140px] h-6"
            title="Per-run provider override"
          >
            {(Object.keys(PROVIDER_OVERRIDE_LABELS) as AgentProviderOverride[]).map((mode) => (
              <option key={mode} value={mode}>
                {PROVIDER_OVERRIDE_LABELS[mode]}
              </option>
            ))}
          </select>
        </label>
        <label
          className="flex items-center gap-1 text-[9px] text-bl-muted shrink-0 cursor-pointer"
          title="Use only the selected provider — no failover to other providers or models"
        >
          <input
            type="checkbox"
            checked={providerLockEnabled}
            disabled={agentRunning}
            onChange={(e) => {
              void setSettings({ providerLockEnabled: e.target.checked })
            }}
            className="h-3 w-3 rounded border-bl-border/50"
          />
          <span className="whitespace-nowrap">Lock provider</span>
        </label>
        <Button
          onClick={() => void handleSubmit()}
          disabled={(busy && composerWorking && !agentRunning) || (!desktop && !projectId)}
          className="flex-1 !py-1 !text-[11px] !min-h-7 !h-7"
        >
          {composerWorking || agentRunning ? <LoadingSpinner /> : null}
          {footerLabel}
        </Button>
      </div>
      <p className="text-[9px] text-bl-muted/60 shrink-0 leading-snug truncate">
        <span className="text-bl-muted/45">⌘↵ run · ⇧↵ newline · Esc stop</span>
      </p>
      </div>
    </div>
  )

  return (
    <div className="flex flex-col h-full min-h-0 w-full overflow-hidden">
      <header className="shrink-0 flex flex-wrap items-center gap-1 py-0.5 border-b border-bl-border/15 px-1 bg-[#0b0c11]/80">
        <Bot className="h-3.5 w-3.5 text-violet-400 shrink-0" />
        <span className="text-[11px] font-semibold text-bl-text truncate mr-auto">
          {project?.name ?? 'Composer'}
        </span>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={() => toggleAgentPanel()}
          className="!px-1.5 !py-0.5 !text-[10px]"
        >
          {agentPanelOpen ? 'Hide agent' : 'Agent'}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={() => setRightPanelOpen(!rightPanelOpen)}
          className="!px-1.5 !py-0.5 !text-[10px]"
        >
          {rightPanelOpen ? 'Hide files' : 'Files'}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={() => setBottomPanelOpen(!bottomPanelOpen)}
          className="!px-1.5 !py-0.5 !text-[10px]"
        >
          {bottomPanelOpen ? 'Hide term' : 'Term'}
        </Button>
        <Button
          variant={showRetryDebug ? 'primary' : 'ghost'}
          size="sm"
          type="button"
          onClick={() => {
            toggleRetryDebug()
            try {
              const next = localStorage.getItem('bl-show-retry-debug') === '1' ? '0' : '1'
              localStorage.setItem('bl-review-approval-debug', next)
            } catch {
              /* ignore */
            }
          }}
          className="!px-1.5 !py-0.5 !text-[9px]"
          title="Show internal retry + approval debug logs"
        >
          Debug
        </Button>
        <Button variant="ghost" size="sm" type="button" onClick={onNewTask} className="!px-2 !py-1 !text-[11px]">
          New
        </Button>
        {!agentRunning && (
          <Button
            variant={fixErrorMode ? 'primary' : 'ghost'}
            size="sm"
            type="button"
            onClick={() => setFixErrorMode(!fixErrorMode)}
            className="!px-2 !py-1 !text-[11px]"
          >
            Fix
          </Button>
        )}
      </header>

      <ComposerAgentLayout
        conversation={<ComposerConversation messages={session?.messages ?? []} />}
        main={mainColumn}
        footer={footerColumn}
      />
    </div>
  )
}
