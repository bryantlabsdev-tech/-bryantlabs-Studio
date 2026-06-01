import { create } from 'zustand'
import type {
  HoverInfo,
  RenamePreview,
  SymbolGraphSnapshot,
  SymbolReference,
} from '@/types/symbol-graph'
import { buildSymbolGraph, getSymbolGraph } from '@/lib/semantic/symbolGraph'
import {
  findReferencesAt,
  getDefinitionAt,
  getHoverAt,
  getRenamePreview,
} from '@/lib/semantic/language-service'
import { ensureSemanticHost, syncEditorTabsToHost } from '@/lib/semantic/project-host'
import { useEditorStore } from '@/store/useEditorStore'

interface SymbolState {
  graph: SymbolGraphSnapshot | null
  building: boolean
  references: SymbolReference[]
  referencesQuery: string | null
  hoverCache: HoverInfo | null
  renamePreview: RenamePreview | null
  renameOpen: boolean

  buildIndex: (projectId: string, force?: boolean) => Promise<void>
  syncEditor: (projectId: string) => void
  goToDefinition: (
    projectId: string,
    file: string,
    line: number,
    column: number
  ) => Promise<boolean>
  findReferences: (
    projectId: string,
    file: string,
    line: number,
    column: number
  ) => Promise<void>
  loadHover: (
    projectId: string,
    file: string,
    line: number,
    column: number
  ) => Promise<HoverInfo | null>
  prepareRename: (
    projectId: string,
    file: string,
    line: number,
    column: number,
    newName: string
  ) => Promise<RenamePreview | null>
  clearReferences: () => void
  setRenameOpen: (open: boolean) => void
  applyRename: (projectId: string) => Promise<boolean>
}

export const useSymbolStore = create<SymbolState>((set, get) => ({
  graph: null,
  building: false,
  references: [],
  referencesQuery: null,
  hoverCache: null,
  renamePreview: null,
  renameOpen: false,

  buildIndex: async (projectId, force) => {
    if (get().building) return
    set({ building: true })
    try {
      syncEditorTabsToHost(projectId, useEditorStore.getState().tabs)
      await ensureSemanticHost(projectId)
      const graph = force
        ? await buildSymbolGraph(projectId)
        : (await getSymbolGraph(projectId)) ?? (await buildSymbolGraph(projectId))
      if (get().graph !== graph) set({ graph })
    } catch {
      if (get().graph !== null) set({ graph: null })
    } finally {
      if (get().building) set({ building: false })
    }
  },

  syncEditor: (projectId) => {
    syncEditorTabsToHost(projectId, useEditorStore.getState().tabs)
    const host = ensureSemanticHost(projectId)
    void host
  },

  goToDefinition: async (projectId, file, line, column) => {
    syncEditorTabsToHost(projectId, useEditorStore.getState().tabs)
    const def = await getDefinitionAt(projectId, file, line, column)
    if (!def) return false
    const editor = useEditorStore.getState()
    try {
      await editor.openFile(projectId, def.file)
      editor.updateCursor(def.file, def.line, def.column)
      useEditorStore.getState().setActive(def.file)
      return true
    } catch {
      return false
    }
  },

  findReferences: async (projectId, file, line, column) => {
    syncEditorTabsToHost(projectId, useEditorStore.getState().tabs)
    const refs = await findReferencesAt(projectId, file, line, column)
    const hover = await getHoverAt(projectId, file, line, column)
    set({
      references: refs,
      referencesQuery: hover?.name ?? `${file}:${line}`,
    })
  },

  loadHover: async (projectId, file, line, column) => {
    syncEditorTabsToHost(projectId, useEditorStore.getState().tabs)
    const hover = await getHoverAt(projectId, file, line, column)
    set({ hoverCache: hover })
    return hover
  },

  prepareRename: async (projectId, file, line, column, newName) => {
    syncEditorTabsToHost(projectId, useEditorStore.getState().tabs)
    const preview = await getRenamePreview(projectId, file, line, column, newName)
    set({ renamePreview: preview, renameOpen: !!preview })
    return preview
  },

  clearReferences: () => set({ references: [], referencesQuery: null }),
  setRenameOpen: (open) => set({ renameOpen: open, renamePreview: open ? get().renamePreview : null }),

  applyRename: async (projectId) => {
    const preview = get().renamePreview
    if (!preview?.edits.length) return false

    const editor = useEditorStore.getState()
    const byFile = new Map<string, typeof preview.edits>()
    for (const e of preview.edits) {
      const list = byFile.get(e.file) ?? []
      list.push(e)
      byFile.set(e.file, list)
    }

    for (const [file, edits] of byFile) {
      let content: string
      const tab = editor.tabs.find((t) => t.path === file)
      if (tab) {
        content = tab.content
      } else {
        const { readProjectFile } = await import('@/lib/ide/files')
        const res = await readProjectFile(projectId, file)
        if (!res.ok || res.content == null) continue
        content = res.content
      }

      const lines = content.split('\n')
      const sorted = [...edits].sort((a, b) => b.line - a.line || b.column - a.column)
      for (const edit of sorted) {
        const lineIdx = edit.line - 1
        const line = lines[lineIdx] ?? ''
        const before = line.slice(0, edit.column - 1)
        const after = line.slice(edit.endColumn - 1)
        lines[lineIdx] = before + edit.newText + after
      }
      const next = lines.join('\n')
      if (tab) {
        editor.updateContent(file, next)
      } else {
        try {
          await editor.openFile(projectId, file)
          editor.updateContent(file, next)
        } catch {
          /* skip */
        }
      }
    }

    set({ renameOpen: false, renamePreview: null })
    syncEditorTabsToHost(projectId, useEditorStore.getState().tabs)
    return true
  },
}))
