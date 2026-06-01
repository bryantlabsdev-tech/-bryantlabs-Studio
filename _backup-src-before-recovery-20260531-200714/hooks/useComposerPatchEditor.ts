import { useEffect, useRef } from 'react'
import type { AgentPatch } from '@/types/agent'
import { useComposerStore } from '@/store/useComposerStore'
import { useEditorStore } from '@/store/useEditorStore'

/** Auto-open revealed / streaming patch files in editor tabs without losing cursor on re-focus. */
export function useComposerPatchEditor(
  projectId: string | undefined,
  patches: AgentPatch[]
): void {
  const revealedPatchIds = useComposerStore((s) => s.revealedPatchIds)
  const streamingPatchId = useComposerStore((s) => s.streamingPatchId)
  const seenRevealRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    seenRevealRef.current = new Set()
  }, [projectId])

  useEffect(() => {
    if (!projectId) return
    for (const id of revealedPatchIds) {
      if (seenRevealRef.current.has(id)) continue
      seenRevealRef.current.add(id)
      const patch = patches.find((p) => p.id === id)
      if (!patch || patch.action === 'delete') continue
      void useEditorStore.getState().openFile(projectId, patch.path).catch(() => {})
    }
  }, [projectId, revealedPatchIds, patches])

  useEffect(() => {
    if (!projectId || !streamingPatchId) return
    const patch = patches.find((p) => p.id === streamingPatchId)
    if (!patch || patch.action === 'delete') return
    const { activePath, tabs } = useEditorStore.getState()
    if (activePath === patch.path && tabs.some((t) => t.path === patch.path)) return
    void useEditorStore.getState().openFile(projectId, patch.path).catch(() => {})
  }, [projectId, streamingPatchId, patches])
}
