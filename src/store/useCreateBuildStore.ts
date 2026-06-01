import { create } from 'zustand'
import type { CreateBuildIntent } from '@/lib/project-creator/create-build-types'
import type {
  CreateBuildTimelineStep,
  CreateBuildAdvancedOptions,
} from '@/lib/project-creator/create-build-types'
import { DEFAULT_CREATE_BUILD_OPTIONS } from '@/lib/project-creator/create-build-types'

export type CreateBuildPhase = 'idle' | 'wizard' | 'running' | 'done' | 'error'

interface CreateBuildState {
  phase: CreateBuildPhase
  intent: CreateBuildIntent | null
  originalTask: string
  options: CreateBuildAdvancedOptions
  steps: CreateBuildTimelineStep[]
  activeStepId: string | null
  error: string | null
  resultPath: string | null
  projectId: string | null
  /** Fired once after flow — AgentPage picks this up */
  pendingAgentTask: string | null

  openCreateBuild: (intent: CreateBuildIntent, originalTask: string) => void
  close: () => void
  setOptions: (partial: Partial<CreateBuildAdvancedOptions>) => void
  setProgress: (steps: CreateBuildTimelineStep[], activeId: string | null, detail?: string) => void
  setRunning: () => void
  setDone: (projectId: string, path: string, agentTask: string | null) => void
  setError: (message: string) => void
  consumePendingAgentTask: () => string | null
}

export const useCreateBuildStore = create<CreateBuildState>((set, get) => ({
  phase: 'idle',
  intent: null,
  originalTask: '',
  options: { ...DEFAULT_CREATE_BUILD_OPTIONS },
  steps: [],
  activeStepId: null,
  error: null,
  resultPath: null,
  projectId: null,
  pendingAgentTask: null,

  openCreateBuild: (intent, originalTask) =>
    set({
      phase: 'wizard',
      intent,
      originalTask,
      options: { ...DEFAULT_CREATE_BUILD_OPTIONS },
      steps: [],
      activeStepId: null,
      error: null,
      resultPath: null,
      projectId: null,
      pendingAgentTask: null,
    }),

  close: () =>
    set({
      phase: 'idle',
      intent: null,
      originalTask: '',
      steps: [],
      activeStepId: null,
      error: null,
      resultPath: null,
      projectId: null,
      pendingAgentTask: null,
    }),

  setOptions: (partial) =>
    set((s) => ({
      options: { ...s.options, ...partial },
    })),

  setProgress: (steps, activeId) =>
    set({
      steps,
      activeStepId: activeId,
      phase: 'running',
    }),

  setRunning: () => set({ phase: 'running', error: null }),

  setDone: (projectId, path, agentTask) =>
    set({
      phase: 'done',
      projectId,
      resultPath: path,
      pendingAgentTask: agentTask,
      error: null,
    }),

  setError: (message) => set({ phase: 'error', error: message }),

  consumePendingAgentTask: () => {
    const task = get().pendingAgentTask
    set({ pendingAgentTask: null })
    return task
  },
}))
