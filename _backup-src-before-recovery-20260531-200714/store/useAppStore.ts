import { create } from 'zustand'
import type { AppSettings, ChatSession, ProjectProfile } from '@/types'
import type { RepoMeta } from '@/types/repo'
import { DEFAULT_SETTINGS } from '@/types'
import { migrateLegacySettings } from '@/lib/ollama'
import {
  loadAllRepoMeta,
  clearRepoIndex,
  selectAndIndexProject,
  rescanProjectRepo,
  cleanupGeneratedFromIndex,
  indexProjectFromElectronDisk,
} from '@/lib/repo/service'
import { isElectronDesktop } from '@/lib/platform'
import { getElectronAPI } from '@/lib/electron/api'
import { useDesktopStore } from '@/store/useDesktopStore'
import { addRecentFolder, refreshNativeRecentMenu } from '@/lib/ide/recent-folders'
import { ensureRepoGraph } from '@/lib/repo/graph'
import { getActiveTierConfig } from '@/store/usePerformanceStore'
import { createProjectProfile, normalizeProjectProfile, slugify } from '@/lib/projects'
import { db } from '@/db/database'
import { syncSystemToolsFromSettings } from '@/lib/system-tools'
import { LAST_ACTIVE_PROJECT_KEY } from '@/lib/active-project'

interface AppState {
  hydrated: boolean
  projects: ProjectProfile[]
  activeProjectId: string | null
  chatSessions: ChatSession[]
  activeChatId: string | null
  settings: AppSettings
  sidebarOpen: boolean
  repoMetaByProject: Record<string, RepoMeta>
  repoScanCount: number | null

  hydrate: () => Promise<void>
  setSidebarOpen: (open: boolean) => void
  setActiveProject: (id: string | null) => void
  /** Internal: update id without full activation (use activateProject from lib/active-project). */
  setActiveProjectIdOnly: (id: string | null) => void
  updateProject: (project: ProjectProfile) => Promise<void>
  addMemoryNote: (projectId: string, note: string) => Promise<boolean>
  setSettings: (settings: Partial<AppSettings>) => Promise<void>
  createChatSession: (projectId: string | null) => Promise<string>
  setActiveChat: (id: string | null) => void
  updateChatSession: (session: ChatSession) => Promise<void>
  deleteChatSession: (id: string) => Promise<void>
  reloadProjects: () => Promise<void>
  reloadChats: () => Promise<void>
  reloadRepoMeta: () => Promise<void>
  createProject: (input: {
    name: string
    purpose?: string
    techStack?: string
    commonCommands?: string
    currentStatus?: string
    projectType?: string
    currentGoal?: string
    buildRules?: string[]
  }) => Promise<ProjectProfile>
  selectRepoFolder: (projectId: string) => Promise<RepoMeta>
  rescanRepo: (projectId: string) => Promise<RepoMeta>
  disconnectRepo: (projectId: string) => Promise<void>
}

export const useAppStore = create<AppState>((set, get) => ({
  hydrated: false,
  projects: [],
  activeProjectId: null,
  chatSessions: [],
  activeChatId: null,
  settings: DEFAULT_SETTINGS,
  sidebarOpen: false,
  repoMetaByProject: {},
  repoScanCount: null,

  hydrate: async () => {
    const [rawProjects, chatSessions, settings] = await Promise.all([
      db.projects.orderBy('name').toArray(),
      db.chatSessions.orderBy('updatedAt').reverse().toArray(),
      db.settings.get('settings'),
    ])
    const projects = rawProjects.map(normalizeProjectProfile)

    let activeProjectId: string | null = null
    try {
      const last = localStorage.getItem(LAST_ACTIVE_PROJECT_KEY)
      if (last && projects.some((p) => p.id === last)) activeProjectId = last
    } catch {
      /* ignore */
    }
    if (!activeProjectId) activeProjectId = projects[0]?.id ?? null
    const activeChatId = chatSessions[0]?.id ?? null

    const normalized = migrateLegacySettings(
      (settings ?? get().settings) as unknown as Record<string, unknown>
    )
    if (!settings || (settings as AppSettings).model !== normalized.model) {
      await db.settings.put(normalized)
    }

    for (const p of projects) {
      await cleanupGeneratedFromIndex(p.id)
    }
    const repoMetaFresh = await loadAllRepoMeta()

    const tierCfg = getActiveTierConfig()
    if (tierCfg.buildRepoGraphOnIndex) {
      for (const p of projects) {
        const m = repoMetaFresh[p.id]
        if (m?.fileCount && !m.graphBuiltAt) {
          try {
            await ensureRepoGraph(p.id)
          } catch {
            /* graph build optional on load */
          }
        }
      }
    }

    set({
      hydrated: true,
      projects,
      chatSessions,
      activeProjectId,
      activeChatId,
      settings: normalized,
      repoMetaByProject: repoMetaFresh,
    })
    void syncSystemToolsFromSettings(normalized.systemTools)
    if (activeProjectId) {
      void import('@/lib/active-project').then(({ activateProject }) =>
        activateProject(activeProjectId)
      )
    }
  },

  reloadRepoMeta: async () => {
    const repoMetaByProject = await loadAllRepoMeta()
    set({ repoMetaByProject })
  },

  createProject: async (input) => {
    const name = input.name.trim()
    if (!name) throw new Error('Project name is required')

    const existing = get().projects
    let slug = slugify(name)
    const slugUsed = new Set(existing.map((p) => p.slug))
    if (slugUsed.has(slug)) {
      let n = 2
      while (slugUsed.has(`${slug}-${n}`)) n++
      slug = `${slug}-${n}`
    }

    const project = createProjectProfile(name, {
      purpose: input.purpose,
      techStack: input.techStack,
      commonCommands: input.commonCommands,
      currentStatus: input.currentStatus ?? 'New — scaffold with Agent',
      projectType: input.projectType,
      currentGoal: input.currentGoal,
      buildRules: input.buildRules,
    })
    project.slug = slug

    await db.projects.add(project)
    set((s) => ({
      projects: [...s.projects, project].sort((a, b) => a.name.localeCompare(b.name)),
      activeProjectId: project.id,
    }))
    const { activateProject } = await import('@/lib/active-project')
    await activateProject(project.id)
    return project
  },

  selectRepoFolder: async (projectId) => {
    set({ repoScanCount: 0, activeProjectId: projectId })
    try {
      let meta: RepoMeta
      if (isElectronDesktop()) {
        const api = getElectronAPI()
        if (!api) throw new Error('Desktop API unavailable')
        const res = await api.selectRepoFolder(projectId)
        if (!res.ok || !res.path) throw new Error('Folder selection cancelled')
        useDesktopStore.getState().setPreviewUrl('', projectId)
        useDesktopStore.getState().setRepoPath(res.path)
        meta = await indexProjectFromElectronDisk(projectId, res.path, (n) => {
          set({ repoScanCount: n })
        })
        await addRecentFolder({
          path: res.path,
          name: res.name ?? res.path.split(/[/\\]/).pop(),
          projectId,
        })
        refreshNativeRecentMenu()
      } else {
        meta = await selectAndIndexProject(projectId, (n) => {
          set({ repoScanCount: n })
        })
      }
      set((s) => ({
        repoMetaByProject: { ...s.repoMetaByProject, [projectId]: meta },
        repoScanCount: null,
      }))
      const { activateProject } = await import('@/lib/active-project')
      await activateProject(projectId)
      return meta
    } catch (e) {
      set({ repoScanCount: null })
      throw e
    }
  },

  rescanRepo: async (projectId) => {
    set({ repoScanCount: 0 })
    try {
      const meta = await rescanProjectRepo(projectId, (n) => {
        set({ repoScanCount: n })
      })
      set((s) => ({
        repoMetaByProject: { ...s.repoMetaByProject, [projectId]: meta },
        repoScanCount: null,
      }))
      return meta
    } catch (e) {
      set({ repoScanCount: null })
      throw e
    }
  },

  disconnectRepo: async (projectId) => {
    await clearRepoIndex(projectId)
    set((s) => {
      const next = { ...s.repoMetaByProject }
      delete next[projectId]
      return { repoMetaByProject: next }
    })
  },

  setSidebarOpen: (open) => set({ sidebarOpen: open }),

  setActiveProjectIdOnly: (id) => set({ activeProjectId: id }),

  setActiveProject: (id) => {
    set({ activeProjectId: id })
    void import('@/lib/active-project').then(({ activateProject }) => activateProject(id))
  },

  updateProject: async (project) => {
    const updated = normalizeProjectProfile({ ...project, updatedAt: Date.now() })
    await db.projects.put(updated)
    set((s) => ({
      projects: s.projects.map((p) => (p.id === updated.id ? updated : p)),
    }))
  },

  addMemoryNote: async (projectId, note) => {
    const trimmed = note.trim()
    if (!trimmed) return false

    const project = get().projects.find((p) => p.id === projectId)
    if (!project) return false

    if (project.memoryNotes.some((n) => n.trim() === trimmed)) return false

    const updated: ProjectProfile = {
      ...project,
      memoryNotes: [...project.memoryNotes, trimmed],
      updatedAt: Date.now(),
    }
    await db.projects.put(updated)
    set((s) => ({
      projects: s.projects.map((p) => (p.id === updated.id ? updated : p)),
    }))
    return true
  },

  setSettings: async (partial) => {
    const next = migrateLegacySettings({
      ...get().settings,
      ...partial,
      id: 'settings',
    } as Record<string, unknown>)
    await db.settings.put(next)
    set({ settings: next })
    void syncSystemToolsFromSettings(next.systemTools)
  },

  createChatSession: async (projectId) => {
    const now = Date.now()
    const session: ChatSession = {
      id: `${now}-${Math.random().toString(36).slice(2, 9)}`,
      projectId,
      title: 'New chat',
      messages: [],
      createdAt: now,
      updatedAt: now,
    }
    await db.chatSessions.add(session)
    set((s) => ({
      chatSessions: [session, ...s.chatSessions],
      activeChatId: session.id,
    }))
    return session.id
  },

  setActiveChat: (id) => set({ activeChatId: id }),

  updateChatSession: async (session) => {
    const updated = { ...session, updatedAt: Date.now() }
    await db.chatSessions.put(updated)
    set((s) => ({
      chatSessions: s.chatSessions
        .map((c) => (c.id === updated.id ? updated : c))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    }))
  },

  deleteChatSession: async (id) => {
    await db.chatSessions.delete(id)
    set((s) => {
      const chatSessions = s.chatSessions.filter((c) => c.id !== id)
      const activeChatId =
        s.activeChatId === id ? (chatSessions[0]?.id ?? null) : s.activeChatId
      return { chatSessions, activeChatId }
    })
  },

  reloadProjects: async () => {
    const projects = await db.projects.orderBy('name').toArray()
    set({ projects })
  },

  reloadChats: async () => {
    const chatSessions = await db.chatSessions.orderBy('updatedAt').reverse().toArray()
    set({ chatSessions })
  },
}))

export function getActiveProject(state: AppState): ProjectProfile | null {
  if (!state.activeProjectId) return null
  return state.projects.find((p) => p.id === state.activeProjectId) ?? null
}

export function getActiveChat(state: AppState): ChatSession | null {
  if (!state.activeChatId) return null
  return state.chatSessions.find((c) => c.id === state.activeChatId) ?? null
}
