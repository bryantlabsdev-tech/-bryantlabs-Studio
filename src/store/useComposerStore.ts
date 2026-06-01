import { create } from 'zustand'
import type {
  ComposerFileActivity,
  ComposerPhase,
  ComposerTimelineStep,
  ComposerTimelineStatus,
} from '@/types/composer'
import type { StructuredDiagnostic } from '@/types/agent-run'
import type { AgentActivityPhase, ComposerToolStep } from '@/types/tool-loop'

/** Who drives composer phase — prevents autonomous sync from clobbering manual review */
export type ComposerRunSource = 'idle' | 'manual' | 'autonomous'

export interface ComposerState {
  phase: ComposerPhase
  runSource: ComposerRunSource
  timeline: ComposerTimelineStep[]
  reasoning: string[]
  fileActivities: ComposerFileActivity[]
  revealedPatchIds: string[]
  streamingPatchId: string | null
  rejectedPatchIds: string[]
  /** Patches already written to disk this review session — prevents double-apply */
  appliedPatchIds: string[]
  /** Single selection for review / diff navigation */
  selectedPatchId: string | null
  isApplying: boolean
  verificationIssues: StructuredDiagnostic[]
  abortController: AbortController | null
  lastTask: string | null
  isStreaming: boolean
  pendingPatchGeneration: boolean
  pendingVerification: boolean
  lastActivityAt: number
  /** File path from latest diagnostic — error fix must edit only this file */
  errorFixTargetFile: string | null
  errorFixTargetLine: number | null
  /** Cursor-style tool steps during autonomous runs */
  toolSteps: ComposerToolStep[]
  agentActivityPhase: AgentActivityPhase
  /** Shown when idle >2s during a run */
  streamHeartbeat: string | null

  reset: () => void
  beginComposerRun: (task: string, source?: ComposerRunSource, greenfield?: boolean) => void
  /** Autonomous run — keeps conversation thread + prior tool steps */
  beginAutonomousSession: (task: string) => void
  completeComposerRun: (detail?: string) => void
  failComposerRun: (message?: string) => void
  setPhase: (phase: ComposerPhase) => void
  setRunSource: (source: ComposerRunSource) => void
  setTimeline: (steps: ComposerTimelineStep[]) => void
  upsertTimelineStep: (id: string, label: string, status: ComposerTimelineStatus, detail?: string) => void
  pushReasoning: (text: string) => void
  setReasoning: (items: string[]) => void
  upsertFileActivity: (activity: ComposerFileActivity) => void
  revealPatch: (patchId: string) => void
  setStreamingPatchId: (id: string | null) => void
  setIsStreaming: (v: boolean) => void
  setPendingPatchGeneration: (v: boolean) => void
  setPendingVerification: (v: boolean) => void
  touchActivity: () => void
  rejectPatch: (patchId: string) => void
  rejectAllPatches: (patchIds: string[]) => void
  clearRejections: () => void
  setSelectedPatchId: (id: string | null) => void
  beginPatchReview: (patchIds: string[]) => void
  markPatchesApplied: (patchIds: string[]) => void
  clearPatchReview: () => void
  /** After approval — keep applied ids, hide review UI, advance phase */
  dismissPatchReview: (phase?: 'applying' | 'verifying' | 'done') => void
  setApplying: (v: boolean) => void
  setVerificationIssues: (issues: StructuredDiagnostic[]) => void
  setAbortController: (ac: AbortController | null) => void
  cancelGeneration: () => void
  setLastTask: (task: string | null) => void
  setErrorFixTarget: (filePath: string | null, line?: number) => void
  pushToolStep: (step: ComposerToolStep) => void
  updateToolStep: (id: string, patch: Partial<ComposerToolStep>) => void
  appendToolStepLiveOutput: (id: string, chunk: string) => void
  clearToolSteps: () => void
  setAgentActivityPhase: (phase: AgentActivityPhase) => void
  setStreamHeartbeat: (label: string | null) => void
}

const INITIAL_TIMELINE: ComposerTimelineStep[] = [
  { id: 'understanding', label: 'Understanding request', status: 'pending' },
  { id: 'reading', label: 'Reading files', status: 'pending' },
  { id: 'imports', label: 'Inspecting imports', status: 'pending' },
  { id: 'planning', label: 'Planning edits', status: 'pending' },
  { id: 'editing', label: 'Editing files', status: 'pending' },
  { id: 'verifying', label: 'Verifying build', status: 'pending' },
  { id: 'review', label: 'Ready for review', status: 'pending' },
]

const GREENFIELD_TIMELINE: ComposerTimelineStep[] = [
  { id: 'understanding', label: 'Understanding request', status: 'pending' },
  { id: 'scaffold', label: 'Creating project', status: 'pending' },
  { id: 'install', label: 'Installing dependencies', status: 'pending' },
  { id: 'devserver', label: 'Starting preview', status: 'pending' },
  { id: 'index', label: 'Indexing repository', status: 'pending' },
  { id: 'preview', label: 'Opening preview', status: 'pending' },
  { id: 'reading', label: 'Reading files', status: 'pending' },
  { id: 'imports', label: 'Inspecting imports', status: 'pending' },
  { id: 'planning', label: 'Planning edits', status: 'pending' },
  { id: 'editing', label: 'Editing files', status: 'pending' },
  { id: 'verifying', label: 'Verifying build', status: 'pending' },
  { id: 'review', label: 'Build complete', status: 'pending' },
]

const STALE_MS = 120_000

function idleFlags(): Pick<
  ComposerState,
  'isStreaming' | 'pendingPatchGeneration' | 'pendingVerification' | 'abortController' | 'streamingPatchId'
> {
  return {
    isStreaming: false,
    pendingPatchGeneration: false,
    pendingVerification: false,
    abortController: null,
    streamingPatchId: null,
  }
}

export const useComposerStore = create<ComposerState>((set, get) => ({
  phase: 'idle',
  runSource: 'idle',
  timeline: INITIAL_TIMELINE.map((s) => ({ ...s })),
  reasoning: [],
  fileActivities: [],
  revealedPatchIds: [],
  streamingPatchId: null,
  rejectedPatchIds: [],
  appliedPatchIds: [],
  selectedPatchId: null,
  isApplying: false,
  verificationIssues: [],
  abortController: null,
  lastTask: null,
  isStreaming: false,
  pendingPatchGeneration: false,
  pendingVerification: false,
  lastActivityAt: 0,
  errorFixTargetFile: null,
  errorFixTargetLine: null,
  toolSteps: [],
  agentActivityPhase: 'idle',
  streamHeartbeat: null,

  reset: () =>
    set({
      phase: 'idle',
      runSource: 'idle',
      errorFixTargetFile: null,
      errorFixTargetLine: null,
      timeline: INITIAL_TIMELINE.map((s) => ({ ...s })),
      reasoning: [],
      fileActivities: [],
      revealedPatchIds: [],
      rejectedPatchIds: [],
      appliedPatchIds: [],
      selectedPatchId: null,
      isApplying: false,
      verificationIssues: [],
      lastTask: null,
      lastActivityAt: 0,
      toolSteps: [],
      agentActivityPhase: 'idle',
      streamHeartbeat: null,
      ...idleFlags(),
    }),

  beginAutonomousSession: (task) => {
    set({
      phase: 'running',
      runSource: 'autonomous',
      lastTask: task,
      lastActivityAt: Date.now(),
      isStreaming: true,
      pendingPatchGeneration: true,
      pendingVerification: false,
      agentActivityPhase: 'thinking',
      toolSteps: [],
      streamHeartbeat: null,
      rejectedPatchIds: [],
      appliedPatchIds: [],
      selectedPatchId: null,
      revealedPatchIds: [],
      streamingPatchId: null,
      verificationIssues: [],
      isApplying: false,
    })
  },

  beginComposerRun: (task, source = 'manual', greenfield = false) => {
    const base = greenfield ? GREENFIELD_TIMELINE : INITIAL_TIMELINE
    set({
      phase: 'running',
      runSource: source,
      timeline: base.map((s) => ({ ...s })),
      reasoning: [],
      fileActivities: [],
      revealedPatchIds: [],
      rejectedPatchIds: [],
      appliedPatchIds: [],
      selectedPatchId: null,
      isApplying: false,
      verificationIssues: [],
      lastTask: task,
      lastActivityAt: Date.now(),
      isStreaming: true,
      pendingPatchGeneration: true,
      pendingVerification: false,
      streamingPatchId: null,
      abortController: null,
      toolSteps: [],
      agentActivityPhase: 'thinking',
    })
  },

  setAgentActivityPhase: (phase) => {
    if (get().agentActivityPhase === phase) return
    set({ agentActivityPhase: phase, lastActivityAt: Date.now() })
  },

  pushToolStep: (step) => {
    const prev = get().toolSteps
    const idx = prev.findIndex((s) => s.id === step.id)
    const next =
      idx >= 0
        ? prev.map((s, i) => (i === idx ? { ...step, ts: Date.now() } : s))
        : [...prev, step].slice(-60)
    set({ toolSteps: next, lastActivityAt: Date.now(), streamHeartbeat: null })
  },

  updateToolStep: (id, patch) => {
    const prev = get().toolSteps
    const idx = prev.findIndex((s) => s.id === id)
    if (idx < 0) return
    const next = [...prev]
    next[idx] = { ...next[idx], ...patch, ts: Date.now() }
    set({ toolSteps: next, lastActivityAt: Date.now(), streamHeartbeat: null })
  },

  appendToolStepLiveOutput: (id, chunk) => {
    const prev = get().toolSteps
    const idx = prev.findIndex((s) => s.id === id)
    if (idx < 0) return
    const step = prev[idx]
    const lines = [...(step.liveOutput ?? [])]
    for (const line of chunk.split(/\r?\n/)) {
      if (line.length) lines.push(line)
    }
    const trimmed = lines.slice(-80)
    const body = trimmed.join('\n')
    const next = [...prev]
    next[idx] = {
      ...step,
      liveOutput: trimmed,
      body,
      status: step.status === 'pending' ? 'running' : step.status,
      ts: Date.now(),
    }
    set({ toolSteps: next, lastActivityAt: Date.now(), streamHeartbeat: null })
  },

  clearToolSteps: () =>
    set({ toolSteps: [], agentActivityPhase: 'idle', streamHeartbeat: null }),

  setStreamHeartbeat: (label) => set({ streamHeartbeat: label }),

  completeComposerRun: (detail) => {
    const store = get()
    if (store.runSource !== 'autonomous') {
      store.upsertTimelineStep('editing', 'Editing files', 'done')
      store.upsertTimelineStep('review', 'Ready for review', 'done', detail ?? 'Review diffs and accept when ready')
    }
    set({
      phase: 'review',
      runSource: store.runSource === 'autonomous' ? 'autonomous' : 'manual',
      lastActivityAt: Date.now(),
      agentActivityPhase: 'idle',
      ...idleFlags(),
    })
  },

  failComposerRun: (message) => {
    if (message && get().runSource !== 'autonomous') {
      get().upsertTimelineStep('editing', 'Editing files', 'failed', message)
    }
    set({
      phase: 'error',
      lastActivityAt: Date.now(),
      agentActivityPhase: 'idle',
      ...idleFlags(),
    })
  },

  setPhase: (phase) => {
    if (get().phase === phase) return
    set({ phase, lastActivityAt: Date.now() })
  },

  setRunSource: (source) => {
    if (get().runSource === source) return
    set({ runSource: source })
  },

  setTimeline: (timeline) => set({ timeline }),

  upsertTimelineStep: (id, label, status, detail) => {
    const prev = get().timeline
    const idx = prev.findIndex((s) => s.id === id)
    const step: ComposerTimelineStep = { id, label, status, detail }
    if (idx >= 0) {
      const next = [...prev]
      next[idx] = { ...next[idx], ...step }
      set({ timeline: next, lastActivityAt: Date.now() })
    } else {
      set({ timeline: [...prev, step], lastActivityAt: Date.now() })
    }
  },

  pushReasoning: (text) => {
    const t = text.trim()
    if (!t) return
    const prev = get().reasoning
    if (prev[prev.length - 1] === t) return
    set({ reasoning: [...prev, t].slice(-16), lastActivityAt: Date.now() })
  },

  setReasoning: (items) => set({ reasoning: items.slice(-16), lastActivityAt: Date.now() }),

  upsertFileActivity: (activity) => {
    const prev = get().fileActivities
    const idx = prev.findIndex((f) => f.path === activity.path)
    if (idx >= 0) {
      const next = [...prev]
      next[idx] = activity
      set({ fileActivities: next, lastActivityAt: Date.now() })
    } else {
      set({ fileActivities: [...prev, activity], lastActivityAt: Date.now() })
    }
  },

  revealPatch: (patchId) => {
    const prev = get().revealedPatchIds
    if (prev.includes(patchId)) return
    set({
      revealedPatchIds: [...prev, patchId],
      streamingPatchId: patchId,
      isStreaming: true,
      lastActivityAt: Date.now(),
    })
  },

  setStreamingPatchId: (id) => {
    if (get().streamingPatchId === id) return
    set({ streamingPatchId: id, lastActivityAt: Date.now() })
  },

  setIsStreaming: (v) => {
    if (get().isStreaming === v) return
    set({ isStreaming: v, lastActivityAt: v ? Date.now() : get().lastActivityAt })
  },

  setPendingPatchGeneration: (v) => {
    if (get().pendingPatchGeneration === v) return
    set({ pendingPatchGeneration: v, lastActivityAt: Date.now() })
  },

  setPendingVerification: (v) => {
    if (get().pendingVerification === v) return
    set({ pendingVerification: v, lastActivityAt: Date.now() })
  },

  touchActivity: () => {
    set({ lastActivityAt: Date.now() })
  },

  rejectPatch: (patchId) => {
    const prev = get().rejectedPatchIds
    if (prev.includes(patchId)) return
    set({ rejectedPatchIds: [...prev, patchId] })
  },

  rejectAllPatches: (patchIds) => set({ rejectedPatchIds: [...patchIds] }),

  clearRejections: () => set({ rejectedPatchIds: [] }),

  setSelectedPatchId: (id) => {
    if (get().selectedPatchId === id) return
    set({ selectedPatchId: id })
  },

  beginPatchReview: (patchIds) => {
    const ids = patchIds.filter(Boolean)
    const applied = get().appliedPatchIds
    const rejected = get().rejectedPatchIds
    const pendingIds = ids.filter((id) => !applied.includes(id) && !rejected.includes(id))
    if (!pendingIds.length) return
    set({
      selectedPatchId: pendingIds[0] ?? null,
      revealedPatchIds: [...new Set([...get().revealedPatchIds, ...pendingIds])],
      phase: 'review',
      isApplying: false,
      lastActivityAt: Date.now(),
    })
  },

  dismissPatchReview: (phase = 'verifying') =>
    set({
      selectedPatchId: null,
      revealedPatchIds: [],
      streamingPatchId: null,
      isApplying: false,
      phase,
      lastActivityAt: Date.now(),
    }),

  markPatchesApplied: (patchIds) => {
    const prev = get().appliedPatchIds
    const next = [...new Set([...prev, ...patchIds])]
    set({ appliedPatchIds: next, lastActivityAt: Date.now() })
  },

  clearPatchReview: () =>
    set({
      rejectedPatchIds: [],
      appliedPatchIds: [],
      selectedPatchId: null,
      revealedPatchIds: [],
      streamingPatchId: null,
      isApplying: false,
      verificationIssues: [],
    }),

  setApplying: (v) => {
    if (get().isApplying === v) return
    set({ isApplying: v, lastActivityAt: Date.now() })
  },

  setVerificationIssues: (issues) => set({ verificationIssues: issues }),

  setAbortController: (ac) => set({ abortController: ac }),

  cancelGeneration: () => {
    get().abortController?.abort()
    set({ phase: 'cancelled', ...idleFlags() })
  },

  setLastTask: (task) => set({ lastTask: task }),

  setErrorFixTarget: (filePath, line) =>
    set({
      errorFixTargetFile: filePath,
      errorFixTargetLine: line ?? null,
    }),
}))

/** True while composer work is in-flight (blocks Accept / Apply). */
export function isComposerWorking(state: ComposerState): boolean {
  if (state.pendingPatchGeneration || state.pendingVerification || state.isStreaming) {
    return true
  }
  if (state.phase === 'running' || state.phase === 'verifying') {
    return true
  }
  return false
}

/** Review actions enabled when patches exist and nothing is actively running. */
export function canUseComposerReview(
  state: ComposerState,
  patchCount: number,
  externalBusy: boolean,
  opts?: { waitingForApproval?: boolean }
): boolean {
  if (patchCount === 0) return false
  if (state.isApplying) return false
  if (opts?.waitingForApproval) return true
  if (externalBusy) return false
  if (isComposerWorking(state)) return false
  return (
    state.phase === 'review' ||
    state.phase === 'done' ||
    (patchCount > 0 && state.phase !== 'applying' && state.phase !== 'error')
  )
}

/** Recover orphaned "running" UI when patches arrived but flags never cleared. */
export function shouldAutoCompleteComposerReview(
  state: ComposerState,
  patchCount: number,
  externalBusy: boolean
): boolean {
  if (externalBusy || patchCount === 0) return false
  if (state.pendingPatchGeneration || state.pendingVerification || state.isStreaming) {
    return false
  }
  return state.phase === 'running' || state.phase === 'verifying'
}

export function isComposerStale(state: ComposerState): boolean {
  if (!state.lastActivityAt) return false
  if (!isComposerWorking(state)) return false
  return Date.now() - state.lastActivityAt > STALE_MS
}
