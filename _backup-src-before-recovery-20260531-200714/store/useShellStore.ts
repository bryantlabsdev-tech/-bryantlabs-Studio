import { create } from 'zustand'

export type ActivityId =
  | 'assistant'
  | 'agent'
  | 'projects'
  | 'repository'
  | 'git'
  | 'preview'
  | 'settings'

const WIDTH_KEY = 'bl-shell-drawer-width'
const DEFAULT_WIDTH = 280
const MIN_WIDTH = 200
const MAX_WIDTH = 480

function loadWidth(): number {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY))
    if (Number.isFinite(n) && n >= MIN_WIDTH && n <= MAX_WIDTH) return n
  } catch {
    /* ignore */
  }
  return DEFAULT_WIDTH
}

interface ShellState {
  drawerOpen: boolean
  activeActivity: ActivityId | null
  drawerWidth: number

  toggleDrawer: () => void
  openDrawer: (activity?: ActivityId) => void
  closeDrawer: () => void
  setActivity: (activity: ActivityId | null) => void
  toggleActivity: (activity: ActivityId) => void
  setDrawerWidth: (width: number) => void
}

export const useShellStore = create<ShellState>((set, get) => ({
  drawerOpen: false,
  activeActivity: null,
  drawerWidth: loadWidth(),

  toggleDrawer: () => {
    const { drawerOpen } = get()
    set({ drawerOpen: !drawerOpen })
  },

  openDrawer: (activity) => {
    set((s) => ({
      drawerOpen: true,
      activeActivity: activity ?? s.activeActivity,
    }))
  },

  closeDrawer: () => set({ drawerOpen: false }),

  setActivity: (activity) => set({ activeActivity: activity }),

  toggleActivity: (activity) => {
    const { activeActivity, drawerOpen } = get()
    if (activeActivity === activity && drawerOpen) {
      set({ drawerOpen: false })
      return
    }
    set({ activeActivity: activity, drawerOpen: true })
  },

  setDrawerWidth: (width) => {
    const w = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width))
    localStorage.setItem(WIDTH_KEY, String(w))
    set({ drawerWidth: w })
  },
}))

export const SHELL_DRAWER_MIN = MIN_WIDTH
export const SHELL_DRAWER_MAX = MAX_WIDTH
