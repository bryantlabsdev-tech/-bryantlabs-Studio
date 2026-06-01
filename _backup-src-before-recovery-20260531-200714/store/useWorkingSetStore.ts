import { create } from 'zustand'

/** Files AI should prioritize in context */
interface WorkingSetState {
  paths: string[]
  add: (path: string) => void
  remove: (path: string) => void
  setPaths: (paths: string[]) => void
  clear: () => void
}

export const useWorkingSetStore = create<WorkingSetState>((set) => ({
  paths: [],
  add: (path) =>
    set((s) => ({
      paths: s.paths.includes(path) ? s.paths : [...s.paths, path].slice(-12),
    })),
  remove: (path) => set((s) => ({ paths: s.paths.filter((p) => p !== path) })),
  setPaths: (paths) => set({ paths: paths.slice(0, 12) }),
  clear: () => set({ paths: [] }),
}))
