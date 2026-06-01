import { create } from 'zustand'
import { readProjectFile, writeProjectFile } from '@/lib/ide/files'
import { languageForPath } from '@/lib/ide/monaco-lang'
import { loadEditorSession, saveEditorSession } from '@/lib/ide/editor-persist'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useWorkingSetStore } from '@/store/useWorkingSetStore'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { recordRecentFile } from '@/lib/ide/recent-navigation'

export interface EditorTab {
  path: string
  /** When set, tab is a standalone file outside the repo index */
  absolutePath?: string
  /** Outside-repo or explicit read-only open */
  readOnly?: boolean
  content: string
  savedContent: string
  language: string
  cursorLine?: number
  cursorColumn?: number
}

interface EditorState {
  tabs: EditorTab[]
  activePath: string | null
  loading: boolean
  sessionProjectId: string | null

  openFile: (projectId: string, path: string) => Promise<void>
  openAbsoluteFile: (absolutePath: string, opts?: { readOnly?: boolean }) => Promise<void>
  closeFile: (path: string, force?: boolean) => boolean
  setActive: (path: string) => void
  updateContent: (path: string, content: string) => void
  updateCursor: (path: string, line: number, column: number) => void
  saveFile: (projectId: string, path?: string) => Promise<boolean>
  saveActive: (projectId: string) => Promise<boolean>
  saveAll: (projectId: string) => Promise<number>
  isDirty: (path: string) => boolean
  hasDirtyTabs: () => boolean
  getActiveTab: () => EditorTab | null
  applyProposedContent: (path: string, content: string) => void
  hydrate: (projectId: string) => Promise<void>
  persist: (projectId: string) => void
  resetSession: () => void
  revealAt: { line: number; column: number } | null
  revealLineInEditor: (line: number, column?: number) => void
  clearReveal: () => void
}

export const useEditorStore = create<EditorState>((set, get) => ({
  tabs: [],
  activePath: null,
  loading: false,
  sessionProjectId: null,
  revealAt: null,

  revealLineInEditor: (line, column = 1) => {
    set({ revealAt: { line: Math.max(1, line), column: Math.max(1, column) } })
  },

  clearReveal: () => {
    if (get().revealAt === null) return
    set({ revealAt: null })
  },

  openFile: async (projectId, path) => {
    const existing = get().tabs.find((t) => t.path === path)
    if (existing) {
      set({ activePath: path, sessionProjectId: projectId })
      useWorkingSetStore.getState().add(path)
      useDesktopStore.getState().setCenterTab('editor')
      recordRecentFile(projectId, path)
      return
    }
    set({ loading: true })
    const res = await readProjectFile(projectId, path)
    set({ loading: false })
    if (!res.ok || res.content == null) {
      throw new Error(res.error ?? 'Failed to open file')
    }
    const tab: EditorTab = {
      path,
      content: res.content,
      savedContent: res.content,
      language: languageForPath(path),
    }
    set((s) => ({
      tabs: [...s.tabs, tab],
      activePath: path,
      sessionProjectId: projectId,
    }))
    useWorkingSetStore.getState().add(path)
    useDesktopStore.getState().setCenterTab('editor')
    recordRecentFile(projectId, path)
  },

  openAbsoluteFile: async (absolutePath, opts) => {
    const norm = absolutePath.replace(/\\/g, '/')
    const existing = get().tabs.find((t) => t.absolutePath === norm)
    if (existing) {
      set({ activePath: existing.path })
      useDesktopStore.getState().setCenterTab('editor')
      return
    }
    const api = (await import('@/lib/electron/api')).getElectronAPI()
    if (!api?.readAbsoluteFile) {
      throw new Error('Open file requires the desktop app')
    }
    const res = await api.readAbsoluteFile(norm)
    if (!res.ok || res.content == null) {
      throw new Error(res.error ?? 'Failed to read file')
    }
    const displayName = norm.split('/').pop() ?? norm
    const tab: EditorTab = {
      path: displayName,
      absolutePath: norm,
      readOnly: opts?.readOnly ?? false,
      content: res.content,
      savedContent: res.content,
      language: languageForPath(displayName),
    }
    set((s) => ({
      tabs: [...s.tabs, tab],
      activePath: displayName,
      sessionProjectId: s.sessionProjectId,
    }))
    useDesktopStore.getState().setCenterTab('editor')
  },

  closeFile: (path, force = false) => {
    const tab = get().tabs.find((t) => t.path === path)
    if (!tab) return true
    if (!force && tab.content !== tab.savedContent) {
      const name = path.split('/').pop() ?? path
      if (!window.confirm(`"${name}" has unsaved changes. Close without saving?`)) {
        return false
      }
    }
    set((s) => {
      const tabs = s.tabs.filter((t) => t.path !== path)
      const activePath =
        s.activePath === path ? tabs[tabs.length - 1]?.path ?? null : s.activePath
      return { tabs, activePath }
    })
    return true
  },

  setActive: (path) => {
    if (get().activePath === path) return
    set({ activePath: path })
    useDesktopStore.getState().setCenterTab('editor')
  },

  updateContent: (path, content) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === path ? { ...t, content } : t)),
    }))
  },

  updateCursor: (path, line, column) => {
    set((s) => {
      const tab = s.tabs.find((t) => t.path === path)
      if (tab?.cursorLine === line && tab?.cursorColumn === column) return s
      return {
        tabs: s.tabs.map((t) =>
          t.path === path ? { ...t, cursorLine: line, cursorColumn: column } : t
        ),
      }
    })
  },

  saveFile: async (projectId, path) => {
    const p = path ?? get().activePath
    if (!p) return false
    const tab = get().tabs.find((t) => t.path === p)
    if (!tab) return false
    if (tab.content === tab.savedContent) return true
    if (tab.readOnly) {
      throw new Error('This file is read-only — use Save As')
    }

    let res: { ok: boolean; error?: string }
    if (tab.absolutePath) {
      const api = (await import('@/lib/electron/api')).getElectronAPI()
      if (!api?.writeAbsoluteFile) {
        throw new Error('Save requires the desktop app')
      }
      res = await api.writeAbsoluteFile(tab.absolutePath, tab.content)
    } else {
      res = await writeProjectFile(projectId, p, tab.content)
    }
    if (!res.ok) throw new Error(res.error ?? 'Save failed')
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.path === p ? { ...t, savedContent: t.content } : t
      ),
    }))
    useWorkspaceStore.getState().recordEdit(p)
    useWorkspaceStore.getState().recordAction({
      type: 'file-save',
      status: 'accepted',
      filePath: p,
      summary: `Saved ${p.split('/').pop()}`,
    })
    useDesktopStore.getState().bumpPreviewReload()
    return true
  },

  saveActive: async (projectId) => get().saveFile(projectId),

  saveAll: async (projectId) => {
    let count = 0
    for (const tab of get().tabs) {
      if (tab.readOnly) continue
      if (tab.content !== tab.savedContent) {
        await get().saveFile(projectId, tab.path)
        count++
      }
    }
    return count
  },

  isDirty: (path) => {
    const tab = get().tabs.find((t) => t.path === path)
    return tab ? tab.content !== tab.savedContent : false
  },

  hasDirtyTabs: () => get().tabs.some((t) => t.content !== t.savedContent),

  getActiveTab: () => {
    const { tabs, activePath } = get()
    return tabs.find((t) => t.path === activePath) ?? null
  },

  applyProposedContent: (path, content) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === path ? { ...t, content } : t)),
      activePath: path,
    }))
    useDesktopStore.getState().setCenterTab('editor')
  },

  hydrate: async (projectId) => {
    const current = get()
    if (current.sessionProjectId === projectId && current.tabs.length > 0) return

    const saved = loadEditorSession(projectId)
    if (!saved?.tabs.length) {
      if (
        current.sessionProjectId === projectId &&
        current.tabs.length === 0 &&
        current.activePath === null
      ) {
        return
      }
      set({ tabs: [], activePath: null, sessionProjectId: projectId })
      return
    }

    const tabs: EditorTab[] = []
    for (const t of saved.tabs) {
      const dirty = t.content !== t.savedContent
      if (dirty) {
        tabs.push({
          ...t,
          language: t.language || languageForPath(t.path),
        })
        continue
      }
      const res = await readProjectFile(projectId, t.path)
      if (res.ok && res.content != null) {
        tabs.push({
          path: t.path,
          content: res.content,
          savedContent: res.content,
          language: languageForPath(t.path),
          cursorLine: t.cursorLine,
          cursorColumn: t.cursorColumn,
        })
      } else if (dirty) {
        tabs.push(t)
      }
    }

    const activePath =
      saved.activePath && tabs.some((t) => t.path === saved.activePath)
        ? saved.activePath
        : tabs[tabs.length - 1]?.path ?? null

    set({ tabs, activePath, sessionProjectId: projectId })
  },

  persist: (projectId) => {
    const { tabs, activePath } = get()
    if (tabs.length === 0) return
    saveEditorSession(projectId, tabs, activePath)
  },

  resetSession: () => set({ tabs: [], activePath: null, sessionProjectId: null }),
}))
