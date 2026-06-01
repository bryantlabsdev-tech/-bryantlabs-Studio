import { db } from '@/db/database'
import { isElectronDesktop } from '@/lib/platform'

export function isDirectoryPickerSupported(): boolean {
  if (isElectronDesktop()) return true
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window
}

export async function pickProjectFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (!isDirectoryPickerSupported()) return null
  try {
    return await window.showDirectoryPicker!({ mode: 'read' })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null
    throw err
  }
}

export async function pickFolderViaInput(): Promise<{
  files: File[]
  folderName: string
} | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.webkitdirectory = true
    input.style.display = 'none'
    document.body.appendChild(input)

    input.onchange = () => {
      const files = [...(input.files ?? [])]
      document.body.removeChild(input)
      if (files.length === 0) {
        resolve(null)
        return
      }
      const first = files[0] as File & { webkitRelativePath?: string }
      const folderName = first.webkitRelativePath?.split('/')[0] ?? 'project'
      resolve({ files, folderName })
    }

    input.oncancel = () => {
      document.body.removeChild(input)
      resolve(null)
    }

    input.click()
  })
}

export async function ensureReadPermission(
  handle: FileSystemDirectoryHandle
): Promise<boolean> {
  const perm = await handle.queryPermission({ mode: 'read' })
  if (perm === 'granted') return true
  const req = await handle.requestPermission({ mode: 'read' })
  return req === 'granted'
}

export async function saveRepoHandle(
  projectId: string,
  handle: FileSystemDirectoryHandle
): Promise<void> {
  await db.repoHandles.put({ projectId, handle })
}

export async function getRepoHandle(
  projectId: string
): Promise<FileSystemDirectoryHandle | null> {
  const row = await db.repoHandles.get(projectId)
  return row?.handle ?? null
}

export async function removeRepoHandle(projectId: string): Promise<void> {
  await db.repoHandles.delete(projectId)
}
