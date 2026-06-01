import { create } from 'zustand'

interface NewProjectDialogState {
  open: boolean
  initialName: string
  openDialog: (initialName?: string) => void
  closeDialog: () => void
}

export const useNewProjectDialogStore = create<NewProjectDialogState>((set) => ({
  open: false,
  initialName: '',
  openDialog: (initialName = '') => set({ open: true, initialName: initialName.trim() }),
  closeDialog: () => set({ open: false, initialName: '' }),
}))
