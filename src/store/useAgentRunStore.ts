import { create } from 'zustand'
import type {
  AgentRun,
  AgentProviderOverride,
  AgentRunStatus,
  ResolvedAIProvider,
  RunApprovalMode,
  StreamEntry,
} from '@/types/agent-run'
import { db } from '@/db/database'
import { generateId } from '@/lib/utils'
import {
  createInitialRun,
  executeAgentRun,
  type RunEngineCallbacks,
} from '@/lib/agent/run-engine'
import {
  buildFollowUpResumeRun,
  canResumeRunWithFollowUp,
} from '@/lib/agent/run-follow-up'
import { buildAgentRunFailureReport } from '@/lib/agent/agent-run-failure-report'
import { isRunStuck, isRunTimedOut } from '@/lib/agent/run-context'
import { getActiveAgentExecutionBudget } from '@/store/usePerformanceStore'
import { resetComposerSyncCursor } from '@/lib/agent/composer-sync'
import { getPendingReviewPatches, normalizeRunApprovalState } from '@/lib/agent/patch-review'
import { routeStreamEntryToLiveUI } from '@/lib/agent/agent-live-stream'
import type { CloudRateLimitProvider } from '@/lib/ai/cloud-rate-limit'
import { buildProviderRecoveryView } from '@/lib/ai/provider-error-ux'
import {
  setCloudRateLimitHandler,
  type CloudRateLimitChoice,
  type CloudRateLimitContext,
} from '@/lib/ai/cloud-rate-limit-recovery'
import type { ProviderDiagnosticsState } from '@/lib/ai/provider-diagnostics'
import type { PlannerParseDiagnosticsState } from '@/lib/ai/planner-parse-diagnostics'
import { emitDecision } from '@/lib/agent/agent-live-stream'
import { useAppStore } from '@/store/useAppStore'
import { restoreCheckpoint } from '@/lib/agent/checkpoints'
import type { AppSettings } from '@/types'
import type { ProjectProfile } from '@/types'
import { getRunControlState } from '@/lib/agent/run-controls'
import { attachRunSummary } from '@/lib/agent/attach-run-summary'

export interface CloudRateLimitState {
  provider: CloudRateLimitProvider
  retryAt: number
  retryAfterSeconds: number
}

/** @deprecated Use CloudRateLimitState */
export type GeminiRateLimitState = CloudRateLimitState

export type { ProviderDiagnosticsState }
export type { PlannerParseDiagnosticsState }

interface AgentRunState {
  activeRun: AgentRun | null
  runs: AgentRun[]
  paused: boolean
  abortRequested: boolean
  approvalResolver: ((approved: boolean) => void) | null
  providerDiagnostics: ProviderDiagnosticsState | null
  plannerParseDiagnostics: PlannerParseDiagnosticsState | null
  cloudRateLimit: CloudRateLimitState | null
  /** @deprecated Use cloudRateLimit */
  geminiRateLimit: CloudRateLimitState | null
  rateLimitResolver: ((choice: CloudRateLimitChoice) => void) | null
  clearProviderDiagnostics: () => void
  setPlannerParseDiagnostics: (d: PlannerParseDiagnosticsState | null) => void
  clearPlannerParseDiagnostics: () => void
  /** Stop in-flight engine work without leaving a cancelled run in the UI. */
  abortActiveRun: () => void
  clearActiveRunState: () => void
  followUpQueue: string[]

  loadRuns: (projectId: string) => Promise<void>
  startAutonomousRun: (opts: {
    project: ProjectProfile
    settings: AppSettings
    sessionId: string
    objective: string
    isErrorFix?: boolean
    approvalMode?: RunApprovalMode
    providerOverride?: AgentProviderOverride
  }) => Promise<void>
  resumeAutonomousRun: (opts: {
    project: ProjectProfile
    settings: AppSettings
    followUpMessage: string
    isErrorFix?: boolean
  }) => Promise<void>
  pauseRun: () => void
  resumeRun: () => void
  stopRun: () => void
  approvePending: () => void
  rejectPending: () => void
  rollbackCheckpoint: (checkpointId: string, projectId: string) => Promise<void>
  appendStream: (entry: StreamEntry) => void
  enqueueFollowUp: (message: string) => void
  drainFollowUps: () => string[]
  updateActiveRunProvider: (meta: {
    activeProvider?: ResolvedAIProvider
    resolvedProvider: ResolvedAIProvider
    resolvedModel: string
    routingReason: string
  }) => void
  resolveCloudRateLimit: (choice: CloudRateLimitChoice) => void
  /** @deprecated Use resolveCloudRateLimit */
  resolveGeminiRateLimit: (choice: CloudRateLimitChoice) => void
}

export function buildCancelledRun(run: AgentRun): AgentRun {
  const stopEntry: StreamEntry = {
    id: generateId(),
    ts: Date.now(),
    type: 'status',
    message: 'Run stopped by user.',
  }
  return {
    ...run,
    status: 'cancelled',
    pendingApproval: undefined,
    error: undefined,
    updatedAt: Date.now(),
    streamLog: [...run.streamLog, stopEntry].slice(-150),
  }
}

function syncCloudRateLimitFields(
  partial: Partial<AgentRunState>
): Partial<AgentRunState> {
  if ('cloudRateLimit' in partial) {
    partial.geminiRateLimit = partial.cloudRateLimit ?? null
  }
  if ('providerDiagnostics' in partial && partial.providerDiagnostics) {
    const d = partial.providerDiagnostics
    partial.cloudRateLimit = {
      provider: d.provider,
      retryAt: d.retryAt,
      retryAfterSeconds: d.retryAfterSeconds,
    }
    partial.geminiRateLimit = partial.cloudRateLimit
  }
  if ('providerDiagnostics' in partial && partial.providerDiagnostics === null) {
    partial.cloudRateLimit = null
    partial.geminiRateLimit = null
  }
  return partial
}

function buildThrottleMessage(ctx: CloudRateLimitContext): string {
  const view = buildProviderRecoveryView({
    provider: ctx.provider,
    lastErrorKind: ctx.lastErrorKind,
    lastErrorMessage: ctx.lastErrorMessage,
    retryAfterSeconds: ctx.retryAfterSeconds,
  })
  if (ctx.lastErrorKind === 'rate_limited' || ctx.lastErrorKind === 'quota_exceeded') {
    return `${view.headline} Retry in ~${ctx.retryAfterSeconds}s when ready.`
  }
  return view.headline
}

function registerCloudRateLimitHandler(
  get: () => AgentRunState,
  set: (partial: Partial<AgentRunState>) => void,
  onStream?: (entry: StreamEntry) => void
): void {
  setCloudRateLimitHandler((ctx) => {
    const retryAt = Date.now() + ctx.retryAfterSeconds * 1000
    const message = buildThrottleMessage(ctx)
    const stepId =
      ctx.lastErrorKind === 'rate_limited' || ctx.lastErrorKind === 'quota_exceeded'
        ? 'cloud_rate_limit'
        : 'provider_error'

    return new Promise<CloudRateLimitChoice>((resolve) => {
      const diagnostics: ProviderDiagnosticsState = {
        ...ctx,
        retryAt,
      }
      set(
        syncCloudRateLimitFields({
          paused: true,
          providerDiagnostics: diagnostics,
          rateLimitResolver: resolve,
        })
      )
      const ar = get().activeRun
      if (ar) {
        const updated: AgentRun = {
          ...ar,
          status: 'waiting_user',
          error: undefined,
          pendingApproval: { stepId, message },
          updatedAt: Date.now(),
        }
        set({ activeRun: updated })
        void db.agentRuns.put(updated)
      }
      const entry: StreamEntry = {
        id: generateId(),
        ts: Date.now(),
        type: 'status',
        message,
      }
      onStream?.(entry)
      emitDecision(message)
    })
  })
}

function unregisterCloudRateLimitHandler(set: (partial: Partial<AgentRunState>) => void): void {
  setCloudRateLimitHandler(null)
  set(
    syncCloudRateLimitFields({
      providerDiagnostics: null,
      cloudRateLimit: null,
      geminiRateLimit: null,
      rateLimitResolver: null,
    })
  )
}

export const useAgentRunStore = create<AgentRunState>((set, get) => ({
  activeRun: null,
  runs: [],
  paused: false,
  abortRequested: false,
  approvalResolver: null,
  providerDiagnostics: null,
  plannerParseDiagnostics: null,
  cloudRateLimit: null,
  geminiRateLimit: null,
  rateLimitResolver: null,
  followUpQueue: [],

  clearProviderDiagnostics: () => {
    set(
      syncCloudRateLimitFields({
        providerDiagnostics: null,
        cloudRateLimit: null,
        geminiRateLimit: null,
      })
    )
  },

  setPlannerParseDiagnostics: (d) => {
    set({ plannerParseDiagnostics: d })
  },

  clearPlannerParseDiagnostics: () => {
    set({ plannerParseDiagnostics: null })
  },

  abortActiveRun: () => {
    set({ abortRequested: true, paused: false, followUpQueue: [] })
    get().approvalResolver?.(false)
    set({ approvalResolver: null })
  },

  clearActiveRunState: () => {
    set({
      activeRun: null,
      plannerParseDiagnostics: null,
      paused: false,
      abortRequested: false,
      approvalResolver: null,
    })
  },

  loadRuns: async (projectId) => {
    const runs = await db.agentRuns
      .where('projectId')
      .equals(projectId)
      .reverse()
      .sortBy('updatedAt')
    set({ runs: runs.slice(0, 20) })
  },

  startAutonomousRun: async (opts) => {
    const { isSubstantiveUserPrompt, logPlannerSkipped } = await import(
      '@/lib/agent/user-prompt'
    )
    if (!isSubstantiveUserPrompt(opts.objective)) {
      logPlannerSkipped('empty', opts.objective)
      return
    }

    const taskId = generateId()
    const run = createInitialRun(
      taskId,
      opts.project.id,
      opts.sessionId,
      opts.objective,
      opts.approvalMode ?? 'auto_safe',
      opts.providerOverride
    )
    await db.agentRuns.add(run)
    resetComposerSyncCursor()
    set({
      activeRun: run,
      paused: false,
      abortRequested: false,
      followUpQueue: [],
      plannerParseDiagnostics: null,
    })

    registerCloudRateLimitHandler(get, set, (entry) => {
      const ar = get().activeRun
      if (!ar) return
      const streamLog = [...ar.streamLog, entry].slice(-150)
      set({ activeRun: { ...ar, streamLog, updatedAt: Date.now() } })
      routeStreamEntryToLiveUI(entry)
    })

    const callbacks: RunEngineCallbacks = {
      onRunUpdate: async (updated) => {
        const prev = get().activeRun
        if (prev?.id === updated.id && prev.streamLog.length > 0) {
          const seen = new Set(updated.streamLog.map((e) => e.id))
          const merged = [
            ...updated.streamLog,
            ...prev.streamLog.filter((e) => !seen.has(e.id)),
          ]
            .sort((a, b) => a.ts - b.ts)
            .slice(-120)
          updated = {
            ...updated,
            streamLog: merged,
            selectedProviderOverride:
              updated.selectedProviderOverride ?? prev.selectedProviderOverride,
            resolvedProvider: updated.resolvedProvider ?? prev.resolvedProvider,
            resolvedModel: updated.resolvedModel ?? prev.resolvedModel,
            routingReason: updated.routingReason ?? prev.routingReason,
          }
        }
        if (prev?.id === updated.id) {
          updated = {
            ...updated,
            selectedProviderOverride:
              updated.selectedProviderOverride ?? prev.selectedProviderOverride,
            resolvedProvider: updated.resolvedProvider ?? prev.resolvedProvider,
            resolvedModel: updated.resolvedModel ?? prev.resolvedModel,
            routingReason: updated.routingReason ?? prev.routingReason,
          }
        }

        const { useComposerStore } = await import('@/store/useComposerStore')
        const composer = useComposerStore.getState()
        const pendingPatchCount = getPendingReviewPatches(
          updated.patches,
          composer.rejectedPatchIds,
          composer.appliedPatchIds
        ).length
        updated = attachRunSummary({ ...updated, ...normalizeRunApprovalState(updated, pendingPatchCount) })

        const wallMs = getActiveAgentExecutionBudget().runWallClockMs
        if (isRunTimedOut(updated, wallMs) || isRunStuck(updated)) {
          const reason = isRunTimedOut(updated, wallMs)
            ? 'Run exceeded time limit'
            : 'Run appeared stuck with no progress'
          const stalled = attachRunSummary({
            ...updated,
            status: 'failed_needs_user',
            error: `${reason}\n\n${buildAgentRunFailureReport(updated)}`,
            updatedAt: Date.now(),
          })
          await db.agentRuns.put(stalled)
          set({ activeRun: stalled, abortRequested: true })
          get().approvalResolver?.(false)
          set({ approvalResolver: null })
          return
        }
        set({ activeRun: updated })

        if (updated.patches.length > 0 && updated.sessionId && updated.status === 'waiting_user') {
          void Promise.all([
            import('@/store/useAgentStore'),
            import('@/store/useComposerStore'),
          ]).then(([{ useAgentStore }, { useComposerStore }]) => {
            const composer = useComposerStore.getState()
            const pending = updated.patches.filter(
              (p) =>
                !composer.appliedPatchIds.includes(p.id) &&
                !composer.rejectedPatchIds.includes(p.id)
            )
            if (!pending.length) return

            const live = useAgentStore.getState().session
            if (live?.id !== updated.sessionId) return
            useAgentStore.setState({
              session: {
                ...live,
                patches: pending,
                phase: live.phase === 'idle' ? 'patches_ready' : live.phase,
                updatedAt: Date.now(),
              },
            })
            composer.beginPatchReview(pending.map((p) => p.id))
          })
        }

        await get().loadRuns(opts.project.id)
      },
      onStream: (entry) => {
        const ar = get().activeRun
        if (!ar) return
        const streamLog = [...ar.streamLog, entry].slice(-150)
        set({ activeRun: { ...ar, streamLog, updatedAt: Date.now() } })
        routeStreamEntryToLiveUI(entry)
      },
      shouldContinue: () => !get().abortRequested,
      isPaused: () => get().paused,
      waitForApproval: (message) =>
        new Promise((resolve) => {
          set({ approvalResolver: resolve })
          const ar = get().activeRun
          if (ar) {
            const existing = ar.pendingApproval
            set({
              activeRun: {
                ...ar,
                status: 'waiting_user',
                pendingApproval: {
                  stepId: existing?.stepId ?? 'apply_patches',
                  message: message || existing?.message || 'Approve to continue',
                },
              },
            })
          }
        }),
    }

    void executeAgentRun(run, {
      project: opts.project,
      settings: opts.settings,
      sessionId: opts.sessionId,
      objective: opts.objective,
      isErrorFix: opts.isErrorFix,
      approvalMode: opts.approvalMode,
      providerOverride: opts.providerOverride ?? run.selectedProviderOverride,
    }, callbacks)
      .then(async (result) => {
        const ar = get().activeRun
        if (ar) {
          const final: AgentRun = {
            ...ar,
            status: result.status as AgentRunStatus,
            error: result.status === 'paused' ? undefined : ar.error,
            pendingApproval:
              result.status === 'paused' ? undefined : ar.pendingApproval,
            updatedAt: Date.now(),
          }
          await db.agentRuns.put(final)
          set({ activeRun: final, paused: result.status === 'paused' })
        }
        await get().loadRuns(opts.project.id)
        const { useAgentStore } = await import('@/store/useAgentStore')
        await useAgentStore.getState().loadSession(opts.sessionId)
      })
      .finally(() => {
        unregisterCloudRateLimitHandler(set)
      })
  },

  resumeAutonomousRun: async (opts) => {
    const ar = get().activeRun
    if (!ar || !canResumeRunWithFollowUp(ar)) {
      throw new Error('No run available to resume with a follow-up.')
    }
    if (!ar.sessionId) {
      throw new Error('Run has no session — start a new task instead.')
    }

    const resumed = buildFollowUpResumeRun({
      run: ar,
      followUpMessage: opts.followUpMessage,
    })
    await db.agentRuns.put(resumed)
    resetComposerSyncCursor()
    set({
      activeRun: resumed,
      paused: false,
      abortRequested: false,
    })

    const sessionId = ar.sessionId
    registerCloudRateLimitHandler(get, set, (entry) => {
      const ar = get().activeRun
      if (!ar) return
      const streamLog = [...ar.streamLog, entry].slice(-150)
      set({ activeRun: { ...ar, streamLog, updatedAt: Date.now() } })
      routeStreamEntryToLiveUI(entry)
    })

    const callbacks: RunEngineCallbacks = {
      onRunUpdate: async (updated) => {
        const prev = get().activeRun
        if (prev?.id === updated.id && prev.streamLog.length > 0) {
          const seen = new Set(updated.streamLog.map((e) => e.id))
          const merged = [
            ...updated.streamLog,
            ...prev.streamLog.filter((e) => !seen.has(e.id)),
          ]
            .sort((a, b) => a.ts - b.ts)
            .slice(-120)
          updated = {
            ...updated,
            streamLog: merged,
            selectedProviderOverride:
              updated.selectedProviderOverride ?? prev.selectedProviderOverride,
            resolvedProvider: updated.resolvedProvider ?? prev.resolvedProvider,
            resolvedModel: updated.resolvedModel ?? prev.resolvedModel,
            routingReason: updated.routingReason ?? prev.routingReason,
          }
        }
        if (prev?.id === updated.id) {
          updated = {
            ...updated,
            selectedProviderOverride:
              updated.selectedProviderOverride ?? prev.selectedProviderOverride,
            resolvedProvider: updated.resolvedProvider ?? prev.resolvedProvider,
            resolvedModel: updated.resolvedModel ?? prev.resolvedModel,
            routingReason: updated.routingReason ?? prev.routingReason,
          }
        }

        const { useComposerStore } = await import('@/store/useComposerStore')
        const composer = useComposerStore.getState()
        const pendingPatchCount = getPendingReviewPatches(
          updated.patches,
          composer.rejectedPatchIds,
          composer.appliedPatchIds
        ).length
        updated = attachRunSummary({ ...updated, ...normalizeRunApprovalState(updated, pendingPatchCount) })

        const wallMs = getActiveAgentExecutionBudget().runWallClockMs
        if (isRunTimedOut(updated, wallMs) || isRunStuck(updated)) {
          const reason = isRunTimedOut(updated, wallMs)
            ? 'Run exceeded time limit'
            : 'Run appeared stuck with no progress'
          const stalled = attachRunSummary({
            ...updated,
            status: 'failed_needs_user',
            error: `${reason}\n\n${buildAgentRunFailureReport(updated)}`,
            updatedAt: Date.now(),
          })
          await db.agentRuns.put(stalled)
          set({ activeRun: stalled, abortRequested: true })
          get().approvalResolver?.(false)
          set({ approvalResolver: null })
          return
        }
        set({ activeRun: updated })

        await get().loadRuns(opts.project.id)
      },
      onStream: (entry) => {
        const live = get().activeRun
        if (!live) return
        const streamLog = [...live.streamLog, entry].slice(-150)
        set({ activeRun: { ...live, streamLog, updatedAt: Date.now() } })
        routeStreamEntryToLiveUI(entry)
      },
      shouldContinue: () => !get().abortRequested,
      isPaused: () => get().paused,
      waitForApproval: (message) =>
        new Promise((resolve) => {
          set({ approvalResolver: resolve })
          const live = get().activeRun
          if (live) {
            const existing = live.pendingApproval
            set({
              activeRun: {
                ...live,
                status: 'waiting_user',
                pendingApproval: {
                  stepId: existing?.stepId ?? 'apply_patches',
                  message: message || existing?.message || 'Approve to continue',
                },
              },
            })
          }
        }),
    }

    void executeAgentRun(
      resumed,
      {
        project: opts.project,
        settings: opts.settings,
        sessionId,
        objective: resumed.objective,
        isErrorFix: opts.isErrorFix,
        approvalMode: resumed.approvalMode,
        providerOverride: resumed.selectedProviderOverride,
      },
      callbacks
    )
      .then(async (result) => {
        const live = get().activeRun
        if (live) {
          const final: AgentRun = {
            ...live,
            status: result.status as AgentRunStatus,
            error: result.status === 'paused' ? undefined : live.error,
            pendingApproval:
              result.status === 'paused' ? undefined : live.pendingApproval,
            updatedAt: Date.now(),
          }
          await db.agentRuns.put(final)
          set({ activeRun: final, paused: result.status === 'paused' })
        }
        await get().loadRuns(opts.project.id)
        const { useAgentStore } = await import('@/store/useAgentStore')
        await useAgentStore.getState().loadSession(sessionId)
      })
      .finally(() => {
        unregisterCloudRateLimitHandler(set)
      })
  },

  pauseRun: () => set({ paused: true }),
  resumeRun: () => {
    const ar = get().activeRun
    if (!ar) return
    const controls = getRunControlState({
      run: ar,
      paused: get().paused,
      pendingPatchCount: ar.patches.length,
      diagnostics: get().providerDiagnostics,
    })
    if (!controls.showContinue) return
    set({ paused: false })
  },

  stopRun: () => {
    const rateResolver = get().rateLimitResolver
    if (rateResolver) {
      rateResolver('save_later')
      unregisterCloudRateLimitHandler(set)
    }
    set({ abortRequested: true, paused: false, followUpQueue: [] })
    const ar = get().activeRun
    if (ar) {
      const updated = buildCancelledRun(ar)
      void db.agentRuns.put(updated)
      set({ activeRun: updated })
    }
    get().approvalResolver?.(false)
    set({ approvalResolver: null })
  },

  approvePending: () => {
    get().approvalResolver?.(true)
    set({ approvalResolver: null, paused: false })
    const ar = get().activeRun
    if (ar?.pendingApproval) {
      const updated = {
        ...ar,
        pendingApproval: undefined,
        updatedAt: Date.now(),
      }
      set({ activeRun: updated })
      void db.agentRuns.put(updated)
    }
  },

  rejectPending: () => {
    get().approvalResolver?.(false)
    set({ approvalResolver: null })
    get().stopRun()
  },

  rollbackCheckpoint: async (checkpointId, projectId) => {
    const cp = await db.agentCheckpoints.get(checkpointId)
    if (!cp) return
    await restoreCheckpoint(projectId, cp)
    const ar = get().activeRun
    if (ar) {
      set({
        activeRun: {
          ...ar,
          streamLog: [
            ...ar.streamLog,
            {
              id: generateId(),
              ts: Date.now(),
              type: 'action',
              message: `Restored checkpoint: ${cp.label}`,
            },
          ],
        },
      })
    }
  },

  appendStream: (entry) => {
    const ar = get().activeRun
    if (!ar) return
    set({ activeRun: { ...ar, streamLog: [...ar.streamLog, entry].slice(-150) } })
  },

  enqueueFollowUp: (message: string) => {
    const t = message.trim()
    if (!t) return
    set({ followUpQueue: [...get().followUpQueue, t] })
  },

  drainFollowUps: () => {
    const q = get().followUpQueue
    set({ followUpQueue: [] })
    return q
  },

  updateActiveRunProvider: (meta) => {
    const ar = get().activeRun
    if (!ar) return
    const active = meta.activeProvider ?? meta.resolvedProvider
    set({
      activeRun: {
        ...ar,
        activeProvider: active,
        resolvedProvider: meta.resolvedProvider,
        resolvedModel: meta.resolvedModel,
        routingReason: meta.routingReason,
        updatedAt: Date.now(),
      },
    })
  },

  resolveCloudRateLimit: (choice) => {
    const resolver = get().rateLimitResolver
    if (!resolver) return
    const diagnostics = get().providerDiagnostics
    set(
      syncCloudRateLimitFields({
        rateLimitResolver: null,
        providerDiagnostics: null,
        cloudRateLimit: null,
        geminiRateLimit: null,
      })
    )
    const ar = get().activeRun
    const throttleStep =
      ar?.pendingApproval?.stepId === 'cloud_rate_limit' ||
      ar?.pendingApproval?.stepId === 'gemini_rate_limit' ||
      ar?.pendingApproval?.stepId === 'provider_error'
    if (throttleStep && ar) {
      if (choice === 'save_later') {
        const updated: AgentRun = {
          ...ar,
          status: 'paused',
          pendingApproval: undefined,
          error: undefined,
          updatedAt: Date.now(),
        }
        set({ activeRun: updated, paused: true })
        void db.agentRuns.put(updated)
      } else if (choice === 'try_free_model' && diagnostics?.nextFreeModelId) {
        void useAppStore.getState().setSettings({
          openrouterModel: diagnostics.nextFreeModelId,
        })
        const updated: AgentRun = {
          ...ar,
          pendingApproval: undefined,
          error: undefined,
          selectedProviderOverride: 'openrouter_cloud',
          resolvedProvider: 'openrouter',
          resolvedModel: diagnostics.nextFreeModelId,
          routingReason: `Switched to free model ${diagnostics.nextFreeModelId}`,
          updatedAt: Date.now(),
        }
        set({ activeRun: updated, paused: false })
        void db.agentRuns.put(updated)
      } else {
        const cloudProvider = diagnostics?.provider ?? get().cloudRateLimit?.provider
        const updated: AgentRun = {
          ...ar,
          pendingApproval: undefined,
          error: undefined,
          selectedProviderOverride:
            choice === 'ollama'
              ? 'ollama_local'
              : cloudProvider === 'openrouter'
                ? 'openrouter_cloud'
                : cloudProvider === 'groq'
                  ? 'groq_cloud'
                  : cloudProvider === 'anthropic'
                    ? 'anthropic_cloud'
                  : cloudProvider === 'gemini'
                    ? 'gemini_cloud_boost'
                    : ar.selectedProviderOverride,
          updatedAt: Date.now(),
        }
        set({ activeRun: updated, paused: false })
        void db.agentRuns.put(updated)
      }
    } else {
      set({ paused: choice !== 'save_later' })
    }
    resolver(choice)
  },

  resolveGeminiRateLimit: (choice) => {
    get().resolveCloudRateLimit(choice)
  },
}))
