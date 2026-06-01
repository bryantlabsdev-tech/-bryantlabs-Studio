import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Pause,
  Play,
  Maximize2,
  ScrollText,
  Square,
  Type,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { ComposerToolStream } from '@/components/agent/composer/ComposerToolStream'
import { ComposerActivityBar } from '@/components/agent/composer/ComposerActivityBar'
import { useComposerStore } from '@/store/useComposerStore'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { useAgentStreamHeartbeat } from '@/hooks/useAgentStreamHeartbeat'
import { useShowRetryDebug } from '@/hooks/useShowRetryDebug'
import {
  STREAM_DENSITY_CLASS,
  useAgentLayoutStore,
  type StreamDensity,
} from '@/store/useAgentLayoutStore'
import { Button } from '@/components/ui/Button'
import { CloudRateLimitBanner } from '@/components/agent/composer/CloudRateLimitBanner'
import { ProviderDiagnosticsPanel } from '@/components/agent/composer/ProviderDiagnosticsPanel'
import { getRunControlState } from '@/lib/agent/run-controls'
import { getPendingReviewPatches } from '@/lib/agent/patch-review'
import { attachRunSummary } from '@/lib/agent/attach-run-summary'
import { RunSummaryCompact } from '@/components/agent/composer/RunSummaryCompact'
import { RunSummaryPanel } from '@/components/agent/composer/RunSummaryPanel'
import { RunSummaryExpandedModal } from '@/components/agent/composer/RunSummaryExpandedModal'
import { LiveRunExpandedModal } from '@/components/agent/composer/LiveRunExpandedModal'

const SECTION_KEY = 'bl-run-log-sections-v1'

type SectionKey = 'summary' | 'steps' | 'technical' | 'files' | 'errors'
type SectionState = Record<SectionKey, boolean>

const DEFAULT_SECTION_STATE: SectionState = {
  summary: true,
  steps: true,
  technical: false,
  files: true,
  errors: false,
}

export function shouldIncrementUnreadCount(opts: {
  autoFollowEnabled: boolean
  hasSeenOutput: boolean
  hasToolStepOutput: boolean
}): boolean {
  return opts.hasSeenOutput && opts.hasToolStepOutput && !opts.autoFollowEnabled
}

function loadSectionState(): SectionState {
  try {
    const raw = localStorage.getItem(SECTION_KEY)
    if (!raw) return DEFAULT_SECTION_STATE
    const parsed = JSON.parse(raw) as Partial<SectionState>
    return { ...DEFAULT_SECTION_STATE, ...parsed }
  } catch {
    return DEFAULT_SECTION_STATE
  }
}

function persistSectionState(next: SectionState): void {
  try {
    localStorage.setItem(SECTION_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
}

function RunLogSection({
  title,
  open,
  onToggle,
  children,
  badge,
}: {
  title: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
  badge?: string
}) {
  return (
    <section className="border-b border-bl-border/15 last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center gap-2 px-2 py-1.5 text-left hover:bg-white/[0.02]"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-bl-muted shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-bl-muted shrink-0" />
        )}
        <span className="text-[11px] font-semibold text-bl-text/95">{title}</span>
        {badge && (
          <span className="ml-auto text-[9px] font-mono text-bl-muted px-1 py-0 rounded bg-white/5">
            {badge}
          </span>
        )}
      </button>
      {open && <div className="px-2 pb-2">{children}</div>}
    </section>
  )
}

/** Unified live run stream — fills available panel height */
export const ComposerRunStream = memo(function ComposerRunStream() {
  const toolSteps = useComposerStore((s) => s.toolSteps)
  const agentActivityPhase = useComposerStore((s) => s.agentActivityPhase)
  const streamHeartbeat = useComposerStore((s) => s.streamHeartbeat)
  const runSource = useComposerStore((s) => s.runSource)
  const rejectedPatchIds = useComposerStore((s) => s.rejectedPatchIds)
  const appliedPatchIds = useComposerStore((s) => s.appliedPatchIds)

  const activeRun = useAgentRunStore((s) => s.activeRun)
  const cloudRateLimit = useAgentRunStore((s) => s.cloudRateLimit)
  const providerDiagnostics = useAgentRunStore((s) => s.providerDiagnostics)
  const plannerParseDiagnostics = useAgentRunStore((s) => s.plannerParseDiagnostics)
  const paused = useAgentRunStore((s) => s.paused)
  const pauseRun = useAgentRunStore((s) => s.pauseRun)
  const resumeRun = useAgentRunStore((s) => s.resumeRun)
  const stopRun = useAgentRunStore((s) => s.stopRun)
  const approvePending = useAgentRunStore((s) => s.approvePending)

  const { showRetryDebug } = useShowRetryDebug()
  const streamDensity = useAgentLayoutStore((s) => s.streamDensity)
  const setStreamDensity = useAgentLayoutStore((s) => s.setStreamDensity)
  const streamAutoScroll = useAgentLayoutStore((s) => s.streamAutoScroll)
  const setStreamAutoScroll = useAgentLayoutStore((s) => s.setStreamAutoScroll)
  const toggleStreamAutoScroll = useAgentLayoutStore((s) => s.toggleStreamAutoScroll)
  const [sections, setSections] = useState<SectionState>(() => loadSectionState())
  const [isNearBottom, setIsNearBottom] = useState(true)
  const [unreadCount, setUnreadCount] = useState(0)
  const [summaryModalOpen, setSummaryModalOpen] = useState(false)
  const [liveRunModalOpen, setLiveRunModalOpen] = useState(false)

  const agentRunning =
    !!activeRun &&
    ![
      'completed',
      'completed_partial',
      'verification_failed',
      'failed',
      'failed_needs_user',
      'cancelled',
      'idle',
    ].includes(activeRun.status)

  useAgentStreamHeartbeat(agentRunning && runSource === 'autonomous')

  const scrollRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const hasSeenOutputRef = useRef(false)

  const runningStep = useMemo(
    () =>
      [...toolSteps]
        .reverse()
        .find((s) => s.status === 'running' || s.status === 'pending' || s.status === 'retrying'),
    [toolSteps]
  )

  const autoFollowEnabled = streamAutoScroll && isNearBottom
  const latestStepSignal = useMemo(() => {
    const latest = toolSteps[toolSteps.length - 1]
    if (!latest) return 'none'
    return `${toolSteps.length}:${latest.id}:${latest.status}:${latest.ts}`
  }, [toolSteps])

  useEffect(() => {
    const hasNewOutput = Boolean(toolSteps.length)
    if (!hasNewOutput) return

    if (!hasSeenOutputRef.current) {
      hasSeenOutputRef.current = true
      if (autoFollowEnabled) {
        endRef.current?.scrollIntoView({ behavior: 'smooth' })
      }
      return
    }

    if (autoFollowEnabled) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' })
      setUnreadCount(0)
    } else if (
      shouldIncrementUnreadCount({
        autoFollowEnabled,
        hasSeenOutput: hasSeenOutputRef.current,
        hasToolStepOutput: hasNewOutput,
      })
    ) {
      setUnreadCount((c) => c + 1)
    }
  }, [latestStepSignal, autoFollowEnabled, toolSteps.length])

  const waitingForUser = activeRun?.status === 'waiting_user'
  const waitingCloudRateLimit =
    waitingForUser &&
    (activeRun?.pendingApproval?.stepId === 'cloud_rate_limit' ||
      activeRun?.pendingApproval?.stepId === 'gemini_rate_limit' ||
      activeRun?.pendingApproval?.stepId === 'provider_error')
  const waitingOpenRouterModel =
    waitingForUser &&
    activeRun?.pendingApproval?.stepId === 'openrouter_model_unavailable'
  const pendingPatchCount = activeRun
    ? getPendingReviewPatches(activeRun.patches, rejectedPatchIds, appliedPatchIds).length
    : 0
  const controls = getRunControlState({
    run: activeRun ?? null,
    paused,
    pendingPatchCount,
    diagnostics: providerDiagnostics,
    hasProviderChange:
      !!activeRun &&
      !!providerDiagnostics &&
      (providerDiagnostics.provider !==
        (activeRun.activeProvider ?? activeRun.resolvedProvider) ||
        providerDiagnostics.model !== activeRun.resolvedModel),
  })
  const continueRun = () => {
    if (controls.canonicalState === 'paused') {
      resumeRun()
      return
    }
    approvePending()
  }

  const statusLabel = waitingOpenRouterModel
    ? 'model unavailable'
    : waitingCloudRateLimit && providerDiagnostics
      ? providerDiagnostics.lastErrorKind === 'invalid_key'
        ? 'provider auth'
        : providerDiagnostics.lastErrorKind === 'offline'
          ? 'provider offline'
          : 'provider paused'
      : waitingForUser
        ? 'needs approval'
        : (activeRun?.status?.replace(/_/g, ' ') ?? 'running')
  const densityClass = STREAM_DENSITY_CLASS[streamDensity]
  const failedRun =
    !waitingCloudRateLimit &&
    (activeRun?.status === 'failed' ||
      activeRun?.status === 'failed_needs_user' ||
      activeRun?.status === 'verification_failed')
  const runCompleted =
    activeRun?.status === 'completed' || activeRun?.status === 'completed_partial'
  const patchCount = activeRun?.patches?.length ?? 0
  const changedFiles = [...new Set(activeRun?.changedFiles ?? [])]
  const previewUpdated =
    activeRun?.completionSummary?.verification.previewUpdated ??
    activeRun?.technicalStatus?.previewRunning ??
    false
  const parseSuccesses = toolSteps.filter((s) => s.stepKind === 'parse_error' && s.status === 'success').length
  const parseFailures = toolSteps.filter((s) => s.stepKind === 'parse_error' && s.status === 'failed').length
  const rollbackSteps = toolSteps.filter((s) => s.stepKind === 'rollback').length
  const stepFailures = toolSteps.filter((s) => s.status === 'failed').length
  const streamLogCount = activeRun?.streamLog?.length ?? 0
  const failedSteps = toolSteps.filter((s) => s.status === 'failed')
  const failedReasons = [...new Set(failedSteps.map((s) => s.summary))]

  const runSummary = useMemo(() => {
    if (!activeRun) return null
    return attachRunSummary(activeRun).runSummary ?? null
  }, [activeRun])

  useEffect(() => {
    setSections((prev) => {
      const next = { ...prev }
      if (runCompleted) next.steps = false
      if (failedRun) next.errors = true
      if (patchCount > 0) next.files = true
      persistSectionState(next)
      return next
    })
  }, [runCompleted, failedRun, patchCount])

  const cycleDensity = () => {
    const order: StreamDensity[] = ['small', 'medium', 'large']
    const i = order.indexOf(streamDensity)
    setStreamDensity(order[(i + 1) % order.length]!)
  }

  const toggleSection = (key: SectionKey) => {
    setSections((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      persistSectionState(next)
      return next
    })
  }

  const setAllSections = (open: boolean) => {
    const next: SectionState = {
      summary: open,
      steps: open,
      technical: open,
      files: open,
      errors: open,
    }
    setSections(next)
    persistSectionState(next)
  }

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const near = distanceFromBottom < 72
    setIsNearBottom(near)
    if (near) setUnreadCount(0)
  }

  const jumpToLatest = () => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
    setIsNearBottom(true)
    setUnreadCount(0)
    if (!streamAutoScroll) setStreamAutoScroll(true)
  }

  if (runSource !== 'autonomous' || (toolSteps.length === 0 && !waitingForUser)) {
    return null
  }

  return (
    <div
      className={cn(
        'relative flex flex-col flex-1 min-h-0 w-full rounded border border-bl-border/25 bg-[#0a0b10]/80 overflow-hidden mx-0',
        densityClass
      )}
    >
      <div className="shrink-0 px-2 py-1 border-b border-bl-border/15 flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-semibold text-violet-300/90">Live Run</span>
        <span
          className={cn(
            'text-[9px] capitalize',
            waitingOpenRouterModel || waitingCloudRateLimit || waitingForUser
              ? 'text-amber-300 font-medium'
              : 'text-bl-muted'
          )}
        >
          {statusLabel}
        </span>
        <div className="ml-auto flex items-center gap-0.5 flex-wrap justify-end">
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => setLiveRunModalOpen(true)}
            className="!px-1.5 !py-0.5 !text-[10px] gap-0.5"
            title="Open full live run logs in a separate resizable popup (not Run Summary)"
          >
            <Maximize2 className="h-3 w-3" />
            Expand Live Run
          </Button>
          <ToolbarBtn
            title={`Density: ${streamDensity}`}
            onClick={cycleDensity}
            active={streamDensity === 'large'}
          >
            <Type className="h-3 w-3" />
          </ToolbarBtn>
          <ToolbarBtn
            title={streamAutoScroll ? 'Auto-scroll on' : 'Auto-scroll off'}
            onClick={toggleStreamAutoScroll}
            active={streamAutoScroll}
          >
            <ScrollText className="h-3 w-3" />
          </ToolbarBtn>
          {controls.showContinue ? (
            <Button variant="ghost" size="sm" type="button" onClick={continueRun} className="!px-1.5 !py-0.5 !text-[10px]">
              <Play className="h-3 w-3 mr-0.5" />
              {controls.continueLabel}
            </Button>
          ) : controls.showPause ? (
            <Button variant="ghost" size="sm" type="button" onClick={pauseRun} className="!px-1.5 !py-0.5 !text-[10px]">
              <Pause className="h-3 w-3 mr-0.5" />
              Pause
            </Button>
          ) : null}
          {controls.showStop && (
            <Button variant="ghost" size="sm" type="button" onClick={stopRun} className="!px-1.5 !py-0.5 !text-[10px] text-red-300/90">
              <Square className="h-3 w-3 mr-0.5" />
              Stop
            </Button>
          )}
        </div>
      </div>

      {runSummary && (
        <RunSummaryCompact
          summary={runSummary}
          onExpandSummary={() => setSummaryModalOpen(true)}
        />
      )}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto flex flex-col px-0.5"
      >
        <div className="shrink-0 flex items-center justify-end gap-1 px-1.5 py-1 border-b border-bl-border/15">
          <button
            type="button"
            className="text-[10px] text-bl-muted hover:text-bl-text"
            onClick={() => setAllSections(true)}
          >
            Expand all
          </button>
          <span className="text-bl-muted/40">·</span>
          <button
            type="button"
            className="text-[10px] text-bl-muted hover:text-bl-text"
            onClick={() => setAllSections(false)}
          >
            Collapse all
          </button>
        </div>

        <RunLogSection
          title="Summary"
          open={sections.summary}
          onToggle={() => toggleSection('summary')}
          badge={activeRun?.status?.replace(/_/g, ' ') ?? 'running'}
        >
          <ComposerActivityBar phase={agentActivityPhase} className="border rounded bg-transparent" />
          <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
            <p className="text-bl-muted">Provider</p>
            <p className="text-bl-text font-mono truncate">
              {activeRun?.activeProvider ?? activeRun?.resolvedProvider ?? '—'} /{' '}
              {activeRun?.resolvedModel ?? '—'}
            </p>
            <p className="text-bl-muted">Files changed</p>
            <p className="text-bl-text tabular-nums">{changedFiles.length}</p>
            <p className="text-bl-muted">Build</p>
            <p className={cn(activeRun?.technicalStatus?.buildPassed ? 'text-emerald-300' : 'text-amber-200')}>
              {activeRun?.technicalStatus?.buildPassed ? 'passed' : 'pending/failed'}
            </p>
            <p className="text-bl-muted">Preview</p>
            <p className={cn(previewUpdated ? 'text-emerald-300' : 'text-amber-200')}>
              {previewUpdated ? 'updated' : 'pending'}
            </p>
          </div>
          <CloudRateLimitBanner />
        </RunLogSection>

        <RunLogSection
          title="Steps"
          open={sections.steps}
          onToggle={() => toggleSection('steps')}
          badge={`${toolSteps.length}`}
        >
          {runningStep && (
            <div className="mb-1 px-2 py-1 border border-violet-500/20 bg-violet-500/8 rounded">
              <p className="text-[9px] text-violet-200/90 font-medium truncate">{runningStep.summary}</p>
              {runningStep.filePath && (
                <p className="text-[9px] font-mono text-bl-muted truncate">{runningStep.filePath}</p>
              )}
            </div>
          )}
          <ComposerToolStream steps={toolSteps} embedded showRetryDebug={showRetryDebug} />
        </RunLogSection>

        <RunLogSection
          title="Technical Details"
          open={sections.technical}
          onToggle={() => toggleSection('technical')}
        >
          <div className="text-[10px] space-y-1">
            <p className="text-bl-muted">Telemetry</p>
            <p className="text-bl-text">
              attempts={activeRun?.attemptCount ?? 0}, retries={activeRun?.retryHistory?.length ?? 0}
            </p>
            <p className="text-bl-muted">
              parser stats: success={parseSuccesses} failed={parseFailures}
            </p>
            <p className="text-bl-muted">
              tool steps: total={toolSteps.length} failed={stepFailures} rollback={rollbackSteps}
            </p>
            <p className="text-bl-muted">stream log entries: {streamLogCount}</p>
          </div>
          <div className="mt-2">
            <ProviderDiagnosticsPanel />
          </div>
          <p className="mt-2 text-[9px] text-bl-muted">Raw logs</p>
          <pre className="mt-1 text-[9px] bg-black/30 rounded p-1.5 max-h-44 overflow-auto whitespace-pre-wrap break-words">
            {(activeRun?.streamLog ?? []).map((e) => `[${e.type}] ${e.message}`).join('\n') || 'No logs yet'}
          </pre>
        </RunLogSection>

        <RunLogSection
          title="File Changes"
          open={sections.files}
          onToggle={() => toggleSection('files')}
          badge={patchCount > 0 ? `${patchCount}` : undefined}
        >
          {patchCount > 0 ? (
            <div className="space-y-1 text-[10px]">
              {activeRun?.patches.slice(0, 20).map((p) => (
                <div key={p.id} className="flex items-start justify-between gap-2 border border-bl-border/20 rounded px-1.5 py-1">
                  <div className="min-w-0">
                    <p className="text-bl-text font-mono truncate">{p.path}</p>
                    <p className="text-bl-muted truncate">{p.summary || p.reason || 'patch change'}</p>
                  </div>
                  <span className="text-[9px] text-violet-300/80 tabular-nums">
                    {p.confidence?.score != null ? `${Math.round(p.confidence.score)}%` : 'n/a'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[10px] text-bl-muted">No patches captured.</p>
          )}
        </RunLogSection>

        <RunLogSection
          title="Errors / Warnings"
          open={sections.errors}
          onToggle={() => toggleSection('errors')}
          badge={failedReasons.length ? `${failedReasons.length}` : undefined}
        >
          {activeRun?.error && (
            <div className="flex items-start gap-1.5 text-red-300/90 text-[10px] mb-1">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <p>{activeRun.error}</p>
            </div>
          )}
          {failedReasons.length > 0 ? (
            <ul className="space-y-1 text-[10px]">
              {failedReasons.map((r) => (
                <li key={r} className="text-amber-200">- {r}</li>
              ))}
            </ul>
          ) : (
            <p className="text-[10px] text-bl-muted">No active warnings.</p>
          )}
          {(providerDiagnostics || plannerParseDiagnostics) && (
            <p className="mt-1 text-[9px] text-bl-muted">
              Suggested fix: switch provider/model or retry with narrower scope.
            </p>
          )}
        </RunLogSection>

        {runSummary && (
          <div className="shrink-0 px-2 py-2 border-t border-violet-500/20">
            <RunSummaryPanel
              summary={runSummary}
              onExpand={() => setSummaryModalOpen(true)}
            />
          </div>
        )}

        {streamHeartbeat && (
          <p className="px-1.5 py-0.5 text-[9px] text-violet-300/80 animate-pulse shrink-0">
            {streamHeartbeat}
          </p>
        )}
        {activeRun?.pendingApproval?.message && waitingOpenRouterModel && (
          <p className="px-1.5 py-0.5 text-[9px] text-amber-200/90 border-t border-amber-500/20 shrink-0">
            {activeRun.pendingApproval.message}
          </p>
        )}
        {activeRun?.error && !cloudRateLimit && !waitingOpenRouterModel && (
          <p className="px-1.5 py-0.5 text-[9px] text-red-300/90 border-t border-red-500/20 shrink-0">
            {activeRun.error}
          </p>
        )}
        <div ref={endRef} className="h-1 shrink-0" />
      </div>
      {!autoFollowEnabled && unreadCount > 0 && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-2 right-2 z-20 rounded-full border border-violet-400/40 bg-violet-500/20 px-2.5 py-1 text-[10px] text-violet-100 shadow hover:bg-violet-500/30"
        >
          ↓ New output{unreadCount > 1 ? ` (${unreadCount})` : ''}
        </button>
      )}

      {runSummary && (
        <RunSummaryExpandedModal
          open={summaryModalOpen}
          onClose={() => setSummaryModalOpen(false)}
          summary={runSummary}
        />
      )}

      <LiveRunExpandedModal
        open={liveRunModalOpen}
        onClose={() => setLiveRunModalOpen(false)}
        activeRun={activeRun ?? null}
        toolSteps={toolSteps}
        patches={activeRun?.patches ?? []}
        agentActivityPhase={agentActivityPhase}
        showRetryDebug={showRetryDebug}
        statusLabel={statusLabel}
      />
    </div>
  )
})

function ToolbarBtn({
  children,
  title,
  onClick,
  active,
}: {
  children: React.ReactNode
  title: string
  onClick: () => void
  active?: boolean
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        'p-1 rounded transition-colors',
        active ? 'bg-violet-500/20 text-violet-300' : 'text-bl-muted hover:text-bl-text hover:bg-white/5'
      )}
    >
      {children}
    </button>
  )
}
