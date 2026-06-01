import { create } from 'zustand'

/** Single source of truth for the linked repo the IDE is working on. */
export interface ActiveProject {
  id: string
  name: string
  rootPath: string | null
  previewUrl: string | null
  devServerStatus: string
  devServerPort: number | null
}

interface ActiveProjectState {
  project: ActiveProject | null
  setProject: (project: ActiveProject | null) => void
}

export const useActiveProjectStore = create<ActiveProjectState>((set) => ({
  project: null,
  setProject: (project) => set({ project }),
}))
