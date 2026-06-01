import { create } from 'zustand'

interface QuickOpenState {
  open: boolean
  query: string
  setOpen: (open: boolean) => void
  setQuery: (query: string) => void
  toggle: () => void
}

export const useQuickOpenStore = create<QuickOpenState>((set) => ({
  open: false,
  query: '',
  setOpen: (open) => set({ open, query: open ? '' : '' }),
  setQuery: (query) => set({ query }),
  toggle: () => set((s) => ({ open: !s.open, query: s.open ? '' : '' })),
}))
