import { create } from 'zustand'
import type { AwarenessSnapshot } from '@/lib/workspace/agent-awareness'
import { presenceLabel, type AgentPresence } from '@/lib/workspace/agent-awareness'

const EMPTY_SNAPSHOT: AwarenessSnapshot = {
  presence: 'idle',
  presenceLabel: presenceLabel('idle'),
  chips: [],
  suggestions: [],
  terminalLabel: 'Terminal idle',
  terminalTone: 'neutral',
  watchingFile: null,
  changedFileCount: 0,
  previewOnline: false,
  previewWarming: false,
}

function snapshotEqual(a: AwarenessSnapshot, b: AwarenessSnapshot): boolean {
  return (
    a.presence === b.presence &&
    a.terminalLabel === b.terminalLabel &&
    a.previewOnline === b.previewOnline &&
    a.previewWarming === b.previewWarming &&
    a.watchingFile === b.watchingFile &&
    a.changedFileCount === b.changedFileCount &&
    a.chips.length === b.chips.length &&
    a.chips.every((c, i) => c.id === b.chips[i]?.id && c.label === b.chips[i]?.label) &&
    a.suggestions.length === b.suggestions.length &&
    a.suggestions.every(
      (s, i) => s.id === b.suggestions[i]?.id && s.label === b.suggestions[i]?.label
    )
  )
}

interface AwarenessState {
  snapshot: AwarenessSnapshot
  previewRefreshing: boolean
  lastErrorFixedAt: number
  presenceOverride: AgentPresence | null
  onFixError: ((instruction: string) => void) | null
  onReviewPatches: (() => void) | null
  setSnapshot: (snapshot: AwarenessSnapshot) => void
  setPreviewRefreshing: (refreshing: boolean) => void
  markErrorFixed: () => void
  setPresenceOverride: (presence: AgentPresence | null) => void
  setAwarenessHandlers: (handlers: {
    onFixError?: ((instruction: string) => void) | null
    onReviewPatches?: (() => void) | null
  }) => void
}

export const useAwarenessStore = create<AwarenessState>((set, get) => ({
  snapshot: EMPTY_SNAPSHOT,
  previewRefreshing: false,
  lastErrorFixedAt: 0,
  presenceOverride: null,
  onFixError: null,
  onReviewPatches: null,

  setSnapshot: (snapshot) => {
    const override = get().presenceOverride
    const merged =
      override != null
        ? { ...snapshot, presence: override, presenceLabel: presenceLabel(override) }
        : snapshot
    if (snapshotEqual(get().snapshot, merged)) return
    set({ snapshot: merged })
  },

  setPreviewRefreshing: (previewRefreshing) => {
    if (get().previewRefreshing === previewRefreshing) return
    set({ previewRefreshing })
  },

  markErrorFixed: () => set({ lastErrorFixedAt: Date.now() }),

  setPresenceOverride: (presenceOverride) => set({ presenceOverride }),

  setAwarenessHandlers: (handlers) =>
    set({
      onFixError: handlers.onFixError ?? null,
      onReviewPatches: handlers.onReviewPatches ?? null,
    }),
}))
