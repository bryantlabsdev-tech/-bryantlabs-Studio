import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'

export interface RecentFolderEntry {
  path: string
  name: string
  projectId: string | null
  openedAt: number
}

const STORAGE_KEY = 'bl-recent-folders'

export async function getRecentFolders(): Promise<RecentFolderEntry[]> {
  if (isElectronDesktop()) {
    const api = getElectronAPI()
    const res = await api?.getRecentFolders()
    if (res?.ok && res.items) return res.items as RecentFolderEntry[]
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as RecentFolderEntry[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export async function addRecentFolder(entry: {
  path: string
  name?: string
  projectId?: string | null
}): Promise<RecentFolderEntry[]> {
  const name = entry.name ?? entry.path.split(/[/\\]/).filter(Boolean).pop() ?? 'project'
  const payload = {
    path: entry.path,
    name,
    projectId: entry.projectId ?? null,
    openedAt: Date.now(),
  }

  if (isElectronDesktop()) {
    const api = getElectronAPI()
    const res = await api?.addRecentFolder(payload)
    api?.notifyRecentsChanged?.()
    if (res?.ok && res.items) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(res.items))
      return res.items as RecentFolderEntry[]
    }
  }

  const prev = await getRecentFolders()
  const next = [payload, ...prev.filter((r) => r.path !== entry.path)].slice(0, 12)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  return next
}

export function refreshNativeRecentMenu(): void {
  getElectronAPI()?.notifyRecentsChanged?.()
}
