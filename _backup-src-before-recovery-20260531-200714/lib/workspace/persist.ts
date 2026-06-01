import type { AiActionRecord, WorkspacePersistedData } from '@/types/workspace'

const KEY_PREFIX = 'bl-workspace-v1'

function key(projectId: string) {
  return `${KEY_PREFIX}:${projectId}`
}

export function loadWorkspaceData(projectId: string): WorkspacePersistedData {
  try {
    const raw = localStorage.getItem(key(projectId))
    if (!raw) return { memoryNotes: [], actions: [], recentEdits: [] }
    const parsed = JSON.parse(raw) as WorkspacePersistedData
    return {
      memoryNotes: parsed.memoryNotes ?? [],
      actions: (parsed.actions ?? []).slice(-80),
      recentEdits: (parsed.recentEdits ?? []).slice(-20),
    }
  } catch {
    return { memoryNotes: [], actions: [], recentEdits: [] }
  }
}

export function saveWorkspaceData(projectId: string, data: WorkspacePersistedData) {
  try {
    localStorage.setItem(
      key(projectId),
      JSON.stringify({
        memoryNotes: data.memoryNotes.slice(-40),
        actions: data.actions.slice(-80),
        recentEdits: data.recentEdits.slice(-20),
      })
    )
  } catch {
    /* quota */
  }
}

export function pushAction(projectId: string, action: AiActionRecord) {
  const data = loadWorkspaceData(projectId)
  data.actions.push(action)
  saveWorkspaceData(projectId, data)
}
