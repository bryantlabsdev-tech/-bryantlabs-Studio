const RECENT_FILES_KEY = 'bl-recent-files'
const RECENT_COMMANDS_KEY = 'bl-recent-commands'
const MAX_RECENT_FILES = 24
const MAX_RECENT_COMMANDS = 12

type RecentFileMap = Record<string, string[]>

function readFiles(): RecentFileMap {
  try {
    const raw = localStorage.getItem(RECENT_FILES_KEY)
    return raw ? (JSON.parse(raw) as RecentFileMap) : {}
  } catch {
    return {}
  }
}

function writeFiles(map: RecentFileMap) {
  try {
    localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(map))
  } catch {
    /* ignore */
  }
}

export function getRecentFiles(projectId: string): string[] {
  return readFiles()[projectId] ?? []
}

export function recordRecentFile(projectId: string, path: string) {
  const map = readFiles()
  const list = [path, ...(map[projectId] ?? []).filter((p) => p !== path)].slice(0, MAX_RECENT_FILES)
  map[projectId] = list
  writeFiles(map)
}

function readCommands(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COMMANDS_KEY)
    return raw ? (JSON.parse(raw) as string[]) : []
  } catch {
    return []
  }
}

function writeCommands(ids: string[]) {
  try {
    localStorage.setItem(RECENT_COMMANDS_KEY, JSON.stringify(ids.slice(0, MAX_RECENT_COMMANDS)))
  } catch {
    /* ignore */
  }
}

export function getRecentCommandIds(): string[] {
  return readCommands()
}

export function recordRecentCommand(commandId: string) {
  const list = [commandId, ...readCommands().filter((id) => id !== commandId)].slice(
    0,
    MAX_RECENT_COMMANDS
  )
  writeCommands(list)
}
