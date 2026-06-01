import { create } from 'zustand'

export type StreamDensity = 'small' | 'medium' | 'large'

const KEYS = {
  streamDensity: 'bl-agent-stream-density',
  streamAutoScroll: 'bl-agent-stream-autoscroll',
} as const

function loadBool(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key)
    if (v === '0') return false
    if (v === '1') return true
  } catch {
    /* ignore */
  }
  return fallback
}

function loadDensity(): StreamDensity {
  try {
    const v = localStorage.getItem(KEYS.streamDensity)
    if (v === 'small' || v === 'medium' || v === 'large') return v
  } catch {
    /* ignore */
  }
  return 'medium'
}

function persist(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* ignore */
  }
}

/** Stream display prefs only — layout uses fixed CSS, not resizable panels */
interface AgentLayoutState {
  streamDensity: StreamDensity
  streamAutoScroll: boolean
  setStreamDensity: (d: StreamDensity) => void
  setStreamAutoScroll: (v: boolean) => void
  toggleStreamAutoScroll: () => void
}

export const useAgentLayoutStore = create<AgentLayoutState>((set, get) => ({
  streamDensity: loadDensity(),
  streamAutoScroll: loadBool(KEYS.streamAutoScroll, true),

  setStreamDensity: (d) => {
    if (get().streamDensity === d) return
    persist(KEYS.streamDensity, d)
    set({ streamDensity: d })
  },
  setStreamAutoScroll: (v) => {
    if (get().streamAutoScroll === v) return
    persist(KEYS.streamAutoScroll, v ? '1' : '0')
    set({ streamAutoScroll: v })
  },
  toggleStreamAutoScroll: () => {
    const next = !get().streamAutoScroll
    persist(KEYS.streamAutoScroll, next ? '1' : '0')
    set({ streamAutoScroll: next })
  },
}))

export const STREAM_DENSITY_CLASS: Record<StreamDensity, string> = {
  small: 'stream-density-sm',
  medium: 'stream-density-md',
  large: 'stream-density-lg',
}
