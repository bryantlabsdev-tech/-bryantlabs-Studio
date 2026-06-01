import { create } from 'zustand'
import type { AgentMessage, AgentPatch, AgentPlan, AgentSession } from '@/types/agent'
import { db } from '@/db/database'
import { generateId } from '@/lib/utils'
import { scorePatchesConfidence } from '@/lib/agent/confidence'
import { groundAgentPlan, loadIndexedPathCatalog } from '@/lib/agent/paths'
import { useComposerStore } from '@/store/useComposerStore'

interface AgentState {
  session: AgentSession | null
  selectedPatchId: string | null
  error: string | null
  statusMessage: string | null

  loadSession: (id: string) => Promise<void>
  createSession: (projectId: string, task: string, title?: string) => Promise<string>
  updateSession: (partial: Partial<AgentSession>) => Promise<void>
  addMessage: (role: AgentMessage['role'], content: string) => Promise<void>
  setSelectedPatch: (id: string | null) => void
  setError: (msg: string | null) => void
  setStatus: (msg: string | null) => void
  reset: () => void
}

function newSession(projectId: string, task: string, title?: string): AgentSession {
  const now = Date.now()
  return {
    id: generateId(),
    projectId,
    title: title ?? task.slice(0, 48),
    task,
    phase: 'idle',
    planApproved: false,
    plan: null,
    patches: [],
    messages: [],
    suggestedCommands: [],
    appliedAt: null,
    lastBackupBatchId: null,
    createdAt: now,
    updatedAt: now,
  }
}

export const useAgentStore = create<AgentState>((set, get) => ({
  session: null,
  selectedPatchId: null,
  error: null,
  statusMessage: null,

  loadSession: async (id) => {
    let session = await db.agentSessions.get(id)
    if (session?.plan) {
      const catalog = await loadIndexedPathCatalog(session.projectId)
      const { plan } = groundAgentPlan(session.plan, catalog)
      let patches = session.patches
      if (patches.length > 0 && !patches[0]?.confidence) {
        patches = scorePatchesConfidence(patches, plan)
      }
      if (plan !== session.plan || patches !== session.patches) {
        session = { ...session, plan, patches }
        await db.agentSessions.put(session)
      }
    }
    set({
      session: session ?? null,
      selectedPatchId: session?.patches[0]?.id ?? null,
    })
    if (session?.patches.length) {
      useComposerStore.getState().beginPatchReview(session.patches.map((p) => p.id))
    }
  },

  createSession: async (projectId, task, title) => {
    const session = newSession(projectId, task, title)
    await db.agentSessions.add(session)
    set({ session, selectedPatchId: null, error: null })
    return session.id
  },

  updateSession: async (partial) => {
    const current = get().session
    if (!current) return
    const updated: AgentSession = {
      ...current,
      ...partial,
      updatedAt: Date.now(),
    }
    await db.agentSessions.put(updated)
    set({ session: updated })
  },

  addMessage: async (role, content) => {
    const current = get().session
    if (!current) return
    const msg: AgentMessage = {
      id: generateId(),
      role,
      content,
      createdAt: Date.now(),
    }
    await get().updateSession({
      messages: [...current.messages, msg],
    })
  },

  setSelectedPatch: (id) => {
    useComposerStore.getState().setSelectedPatchId(id)
    set({ selectedPatchId: id })
  },
  setError: (msg) => set({ error: msg }),
  setStatus: (msg) => set({ statusMessage: msg }),
  reset: () => {
    useComposerStore.getState().clearPatchReview()
    set({ session: null, selectedPatchId: null, error: null, statusMessage: null })
  },
}))

export async function persistPlan(sessionId: string, plan: AgentPlan): Promise<void> {
  const s = await db.agentSessions.get(sessionId)
  if (!s) return
  await db.agentSessions.put({
    ...s,
    plan,
    phase: 'plan_ready',
    updatedAt: Date.now(),
  })
}

export async function persistPatches(
  sessionId: string,
  patches: AgentPatch[],
  suggestedCommands: string[]
): Promise<void> {
  const s = await db.agentSessions.get(sessionId)
  if (!s) return
  const updated: AgentSession = {
    ...s,
    patches,
    suggestedCommands,
    phase: 'patches_ready',
    updatedAt: Date.now(),
  }
  await db.agentSessions.put(updated)

  const live = useAgentStore.getState().session
  if (live?.id === sessionId) {
    useAgentStore.setState({ session: updated })
    const composer = useComposerStore.getState()
    const pending = patches.filter(
      (p) =>
        !composer.appliedPatchIds.includes(p.id) &&
        !composer.rejectedPatchIds.includes(p.id)
    )
    if (pending.length) {
      composer.beginPatchReview(pending.map((p) => p.id))
    }
  }
}
