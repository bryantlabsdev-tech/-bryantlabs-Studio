import { useEditorStore } from '@/store/useEditorStore'
import { useWorkingSetStore } from '@/store/useWorkingSetStore'

/** Paths the IDE prioritizes for repo grounding (open file + working set). */
export function getIdePriorityPaths(): string[] {
  const active = useEditorStore.getState().activePath
  const working = useWorkingSetStore.getState().paths
  return [...new Set([...(active ? [active] : []), ...working])].slice(0, 12)
}
