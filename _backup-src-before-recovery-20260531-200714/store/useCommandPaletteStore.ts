import { create } from 'zustand'

export type CommandPaletteMode = 'commands' | 'go-to-line'

interface CommandPaletteState {
  open: boolean
  query: string
  mode: CommandPaletteMode
  lineInput: string
  setOpen: (open: boolean) => void
  setQuery: (query: string) => void
  setMode: (mode: CommandPaletteMode) => void
  setLineInput: (line: string) => void
  toggle: () => void
  close: () => void
}

export const useCommandPaletteStore = create<CommandPaletteState>((set) => ({
  open: false,
  query: '',
  mode: 'commands',
  lineInput: '',
  setOpen: (open) =>
    set({
      open,
      query: open ? '' : '',
      mode: 'commands',
      lineInput: open ? '' : '',
    }),
  setQuery: (query) => set({ query }),
  setMode: (mode) => set({ mode, query: mode === 'go-to-line' ? '' : '' }),
  setLineInput: (lineInput) => set({ lineInput }),
  toggle: () =>
    set((s) => ({
      open: !s.open,
      query: s.open ? '' : '',
      mode: 'commands',
      lineInput: s.open ? '' : '',
    })),
  close: () => set({ open: false, query: '', mode: 'commands', lineInput: '' }),
}))
