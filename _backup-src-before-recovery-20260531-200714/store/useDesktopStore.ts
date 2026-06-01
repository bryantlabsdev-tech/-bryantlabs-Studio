import { create } from 'zustand'
import {
  clampAgentPanelWidth,
  clampBottomPanelHeight,
  clampRightPanelWidth,
  getAgentPanelBounds,
  getBottomPanelBounds,
  getRightPanelBounds,
} from '@/lib/layout/panel-bounds'
import type {
  DevServerLogEntry,
  DevServerSessionInfo,
  DevServerStatus,
} from '@/types/electron'

export type AgentCenterTab = 'agent' | 'editor' | 'preview' | 'memory' | 'settings'
export type BottomPanelTab = 'terminal' | 'logs' | 'problems' | 'output'
export type RightPanelTab =
  | 'explorer'
  | 'symbols'
  | 'references'
  | 'diagnostics'
  | 'memory'
  | 'context'
  | 'runs'
  | 'diff'
  | 'perf'

const RIGHT_WIDTH_KEY = 'bl-right-panel-width'
const DEFAULT_RIGHT_WIDTH = getRightPanelBounds().default
const AGENT_WIDTH_KEY = 'bl-agent-panel-width'
const AGENT_OPEN_KEY = 'bl-agent-panel-open'
const DEFAULT_AGENT_WIDTH = getAgentPanelBounds().default
const BOTTOM_HEIGHT_KEY = 'bl-bottom-panel-height'
const BOTTOM_OPEN_KEY = 'bl-bottom-panel-open'
const BOTTOM_TAB_KEY = 'bl-bottom-tab'
const CENTER_TAB_KEY = 'bl-center-tab'
const RIGHT_OPEN_KEY = 'bl-right-panel-open'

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

function loadCenterTab(): AgentCenterTab {
  try {
    const t = localStorage.getItem(CENTER_TAB_KEY)
    if (t === 'files' || t === 'agent') return 'editor'
    if (t && ['editor', 'preview', 'memory', 'settings'].includes(t)) {
      return t as AgentCenterTab
    }
  } catch {
    /* ignore */
  }
  return 'editor'
}

function loadBottomTab(): BottomPanelTab {
  try {
    const t = localStorage.getItem(BOTTOM_TAB_KEY)
    if (t && ['terminal', 'logs', 'problems', 'output'].includes(t)) {
      return t as BottomPanelTab
    }
  } catch {
    /* ignore */
  }
  return 'terminal'
}
function loadAgentWidth(): number {
  try {
    const n = Number(localStorage.getItem(AGENT_WIDTH_KEY))
    if (Number.isFinite(n)) return clampAgentPanelWidth(n)
  } catch {
    /* ignore */
  }
  return DEFAULT_AGENT_WIDTH
}

function loadRightWidth(): number {
  try {
    const n = Number(localStorage.getItem(RIGHT_WIDTH_KEY))
    if (Number.isFinite(n)) return clampRightPanelWidth(n)
  } catch {
    /* ignore */
  }
  return DEFAULT_RIGHT_WIDTH
}

function loadBottomHeight(): number {
  const { default: fallback, min, max } = getBottomPanelBounds()
  try {
    const n = Number(localStorage.getItem(BOTTOM_HEIGHT_KEY))
    if (Number.isFinite(n) && n >= min && n <= max) return n
  } catch {
    /* ignore */
  }
  return fallback
}

interface DesktopState {
  centerTab: AgentCenterTab
  bottomTab: BottomPanelTab
  bottomPanelOpen: boolean
  bottomPanelHeight: number
  previewUrl: string
  previewReloadTick: number
  previewReachable: boolean
  previewProjectId: string | null
  devServerCommand: string
  devServerStatus: DevServerStatus
  devServerLogs: DevServerLogEntry[]
  devServerSession: DevServerSessionInfo | null
  repoPath: string | null
  terminalIds: string[]
  activeTerminalId: string | null
  /** Bumped when main-process terminal streams output (global bridge). */
  terminalOutputSeq: number
  lastTerminalWrite: { id: string; data: string } | null
  lastTerminalExitId: string | null
  rightPanelOpen: boolean
  rightPanelTab: RightPanelTab
  rightPanelWidth: number
  agentPanelOpen: boolean
  agentPanelWidth: number

  setCenterTab: (tab: AgentCenterTab) => void
  setBottomTab: (tab: BottomPanelTab) => void
  setBottomPanelOpen: (open: boolean) => void
  setBottomPanelHeight: (h: number) => void
  setPreviewUrl: (url: string, projectId?: string | null) => void
  setPreviewReachable: (reachable: boolean) => void
  setPreviewProjectId: (projectId: string | null) => void
  bumpPreviewReload: () => void
  setDevServerCommand: (cmd: string) => void
  setDevServerStatus: (status: DevServerStatus) => void
  setDevServerSession: (session: DevServerSessionInfo | null) => void
  appendDevLog: (entry: DevServerLogEntry) => void
  setDevServerLogs: (logs: DevServerLogEntry[]) => void
  setRepoPath: (path: string | null) => void
  addTerminal: (id: string) => void
  removeTerminal: (id: string) => void
  setActiveTerminal: (id: string | null) => void
  appendTerminalOutput: (id: string, data: string) => void
  handleTerminalExit: (id: string) => void
  setRightPanelTab: (tab: RightPanelTab) => void
  setRightPanelOpen: (open: boolean) => void
  toggleRightPanel: () => void
  openRightPanel: (tab?: RightPanelTab) => void
  setRightPanelWidth: (width: number) => void
  setAgentPanelOpen: (open: boolean) => void
  toggleAgentPanel: () => void
  setAgentPanelWidth: (width: number) => void
}

const DEV_CMD_KEY = 'bl-agent-dev-cmd'

function previewStorageKey(projectId: string): string {
  return `bl-agent-preview:${projectId}`
}

export function loadPreviewUrlForProject(projectId: string | null | undefined): string {
  if (!projectId) return ''
  try {
    return localStorage.getItem(previewStorageKey(projectId)) ?? ''
  } catch {
    return ''
  }
}

function loadDevCommand(): string {
  try {
    return localStorage.getItem(DEV_CMD_KEY) ?? 'npm run dev'
  } catch {
    return 'npm run dev'
  }
}

export const useDesktopStore = create<DesktopState>((set, get) => ({
  centerTab: loadCenterTab(),
  bottomTab: loadBottomTab(),
  bottomPanelOpen: loadBool(BOTTOM_OPEN_KEY, true),
  bottomPanelHeight: loadBottomHeight(),
  previewUrl: '',
  previewReloadTick: 0,
  previewReachable: false,
  previewProjectId: null,
  devServerCommand: loadDevCommand(),
  devServerStatus: 'stopped',
  devServerLogs: [],
  devServerSession: null,
  repoPath: null,
  terminalIds: [],
  activeTerminalId: null,
  terminalOutputSeq: 0,
  lastTerminalWrite: null,
  lastTerminalExitId: null,
  rightPanelOpen: loadBool(RIGHT_OPEN_KEY, true),
  rightPanelTab: 'explorer',
  rightPanelWidth: loadRightWidth(),
  agentPanelOpen: loadBool(AGENT_OPEN_KEY, true),
  agentPanelWidth: loadAgentWidth(),

  setCenterTab: (tab) => {
    const resolved = tab === 'agent' ? 'editor' : tab
    if (get().centerTab === resolved) return
    localStorage.setItem(CENTER_TAB_KEY, resolved)
    set({ centerTab: resolved })
  },
  setBottomTab: (tab) => {
    if (get().bottomTab === tab) return
    localStorage.setItem(BOTTOM_TAB_KEY, tab)
    set({ bottomTab: tab })
  },
  setBottomPanelOpen: (open) => {
    if (get().bottomPanelOpen === open) return
    localStorage.setItem(BOTTOM_OPEN_KEY, open ? '1' : '0')
    set({ bottomPanelOpen: open })
  },
  setBottomPanelHeight: (h) => {
    const height = clampBottomPanelHeight(h)
    if (get().bottomPanelHeight === height) return
    localStorage.setItem(BOTTOM_HEIGHT_KEY, String(height))
    set({ bottomPanelHeight: height })
  },
  setPreviewUrl: (url, projectId) => {
    const pid = projectId ?? get().previewProjectId
    if (get().previewUrl === url && !projectId) return
    if (pid && url) {
      try {
        localStorage.setItem(previewStorageKey(pid), url)
      } catch {
        /* ignore */
      }
    }
    set({
      previewUrl: url,
      ...(pid ? { previewProjectId: pid } : {}),
    })
  },
  setPreviewReachable: (reachable) => {
    if (get().previewReachable === reachable) return
    set({ previewReachable: reachable })
  },
  setPreviewProjectId: (projectId) => {
    if (get().previewProjectId === projectId) return
    set({ previewProjectId: projectId })
  },
  bumpPreviewReload: () =>
    set((s) => ({ previewReloadTick: s.previewReloadTick + 1 })),
  setDevServerCommand: (cmd) => {
    if (get().devServerCommand === cmd) return
    localStorage.setItem(DEV_CMD_KEY, cmd)
    set({ devServerCommand: cmd })
  },
  setDevServerStatus: (status) => {
    if (get().devServerStatus === status) return
    set({ devServerStatus: status })
  },
  setDevServerSession: (session) => {
    const prev = get().devServerSession
    if (
      prev?.projectId === session?.projectId &&
      prev?.previewUrl === session?.previewUrl &&
      prev?.status === session?.status &&
      prev?.port === session?.port &&
      prev?.previewReachable === session?.previewReachable &&
      prev?.processAlive === session?.processAlive
    ) {
      return
    }
    const reachable = session?.previewReachable ?? false
    const alive =
      session?.processAlive ?? session?.alive ?? false
    const active =
      alive || session?.status === 'starting' || session?.status === 'running'
    set({
      devServerSession: session,
      previewReachable: reachable,
      ...(session?.previewUrl
        ? { previewUrl: session.previewUrl }
        : active
          ? { previewUrl: '' }
          : {}),
    })
  },
  appendDevLog: (entry) =>
    set((s) => {
      const pid = s.previewProjectId
      if (pid && entry.projectId && entry.projectId !== pid) return s
      const last = s.devServerLogs[s.devServerLogs.length - 1]
      if (last?.ts === entry.ts && last?.line === entry.line) return s
      return {
        devServerLogs: [...s.devServerLogs, entry].slice(-500),
      }
    }),
  setDevServerLogs: (logs) => {
    const prev = get().devServerLogs
    if (
      prev.length === logs.length &&
      prev.every((e, i) => e.ts === logs[i]?.ts && e.line === logs[i]?.line)
    ) {
      return
    }
    set({ devServerLogs: logs })
  },
  setRepoPath: (path) => {
    if (get().repoPath === path) return
    set({ repoPath: path })
  },
  addTerminal: (id) =>
    set((s) => ({
      terminalIds: [...s.terminalIds, id],
      activeTerminalId: id,
    })),
  removeTerminal: (id) =>
    set((s) => {
      const terminalIds = s.terminalIds.filter((t) => t !== id)
      return {
        terminalIds,
        activeTerminalId:
          s.activeTerminalId === id ? terminalIds[terminalIds.length - 1] ?? null : s.activeTerminalId,
      }
    }),
  setActiveTerminal: (id) => set({ activeTerminalId: id }),
  appendTerminalOutput: (id, data) =>
    set((s) => ({
      terminalOutputSeq: s.terminalOutputSeq + 1,
      lastTerminalWrite: { id, data },
    })),
  handleTerminalExit: (id) =>
    set((s) => {
      const terminalIds = s.terminalIds.filter((t) => t !== id)
      return {
        lastTerminalExitId: id,
        terminalIds,
        activeTerminalId:
          s.activeTerminalId === id ? terminalIds[terminalIds.length - 1] ?? null : s.activeTerminalId,
      }
    }),
  setRightPanelTab: (tab) => {
    const s = get()
    if (s.rightPanelTab === tab && s.rightPanelOpen) return
    set({ rightPanelTab: tab, rightPanelOpen: true })
  },
  setRightPanelOpen: (open) => {
    if (get().rightPanelOpen === open) return
    localStorage.setItem(RIGHT_OPEN_KEY, open ? '1' : '0')
    set({ rightPanelOpen: open })
  },
  toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
  openRightPanel: (tab) =>
    set((s) => {
      const nextTab = tab ?? s.rightPanelTab
      if (s.rightPanelOpen && nextTab === s.rightPanelTab) return s
      return {
        rightPanelOpen: true,
        rightPanelTab: nextTab,
      }
    }),
  setRightPanelWidth: (width) => {
    const w = clampRightPanelWidth(width)
    if (get().rightPanelWidth === w) return
    localStorage.setItem(RIGHT_WIDTH_KEY, String(w))
    set({ rightPanelWidth: w })
  },
  setAgentPanelOpen: (open) => {
    if (get().agentPanelOpen === open) return
    localStorage.setItem(AGENT_OPEN_KEY, open ? '1' : '0')
    set({ agentPanelOpen: open })
  },
  toggleAgentPanel: () => {
    const next = !get().agentPanelOpen
    localStorage.setItem(AGENT_OPEN_KEY, next ? '1' : '0')
    set({ agentPanelOpen: next })
  },
  setAgentPanelWidth: (width) => {
    const w = clampAgentPanelWidth(width)
    if (get().agentPanelWidth === w) return
    localStorage.setItem(AGENT_WIDTH_KEY, String(w))
    set({ agentPanelWidth: w })
  },
}))
