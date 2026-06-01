import type { EditorTab } from '@/store/useEditorStore'

const STORAGE_KEY = 'bl-editor-sessions'
const MAX_TABS = 24
const MAX_BYTES_PER_TAB = 400_000

interface ProjectEditorSession {
  tabs: EditorTab[]
  activePath: string | null
}

type SessionMap = Record<string, ProjectEditorSession>

function readAll(): SessionMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as SessionMap
  } catch {
    return {}
  }
}

function writeAll(map: SessionMap) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    /* quota exceeded — skip */
  }
}

export function loadEditorSession(projectId: string): ProjectEditorSession | null {
  const map = readAll()
  const session = map[projectId]
  if (!session?.tabs?.length) return null
  return {
    activePath: session.activePath,
    tabs: session.tabs.slice(0, MAX_TABS),
  }
}

export function saveEditorSession(
  projectId: string,
  tabs: EditorTab[],
  activePath: string | null
) {
  const trimmed = tabs.slice(0, MAX_TABS).map((t) => {
    let content = t.content
    if (content.length > MAX_BYTES_PER_TAB) {
      content = content.slice(0, MAX_BYTES_PER_TAB)
    }
    return { ...t, content }
  })
  const map = readAll()
  map[projectId] = { tabs: trimmed, activePath }
  writeAll(map)
}

export function clearEditorSession(projectId: string) {
  const map = readAll()
  delete map[projectId]
  writeAll(map)
}
