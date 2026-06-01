import type { RepoFileRecord } from '@/types/repo'
import {
  MAX_CONTENT_CHARS,
  MAX_FILE_BYTES,
  MAX_FILES_PER_PROJECT,
} from '@/lib/repo/constants'
import { getExtension, isIndexableFile, shouldIgnorePath } from '@/lib/repo/ignore'

async function readFileText(file: File): Promise<string | null> {
  if (file.size > MAX_FILE_BYTES) return null
  try {
    const text = await file.text()
    if (text.includes('\0')) return null
    return text.length > MAX_CONTENT_CHARS
      ? text.slice(0, MAX_CONTENT_CHARS)
      : text
  } catch {
    return null
  }
}

async function fileFromHandle(
  handle: FileSystemFileHandle
): Promise<RepoFileRecord | null> {
  const file = await handle.getFile()
  if (!isIndexableFile(file.name)) return null

  const content = await readFileText(file)
  const ext = getExtension(file.name)

  return {
    projectId: '',
    path: '',
    name: file.name,
    extension: ext,
    size: file.size,
    content: content ?? '',
    indexedAt: Date.now(),
  }
}

export async function scanDirectoryHandle(
  projectId: string,
  dirHandle: FileSystemDirectoryHandle,
  onProgress?: (count: number) => void
): Promise<RepoFileRecord[]> {
  const results: RepoFileRecord[] = []

  async function walk(
    handle: FileSystemDirectoryHandle,
    prefix: string
  ): Promise<void> {
    if (results.length >= MAX_FILES_PER_PROJECT) return

    for await (const [name, entry] of handle.entries()) {
      if (results.length >= MAX_FILES_PER_PROJECT) break

      const rel = prefix ? `${prefix}/${name}` : name
      if (shouldIgnorePath(rel)) continue

      if (entry.kind === 'directory') {
        await walk(entry as FileSystemDirectoryHandle, rel)
      } else if (entry.kind === 'file') {
        const base = await fileFromHandle(entry as FileSystemFileHandle)
        if (!base) continue
        results.push({
          ...base,
          projectId,
          path: rel,
        })
        onProgress?.(results.length)
      }
    }
  }

  await walk(dirHandle, '')
  return results
}

/** Fallback for browsers without showDirectoryPicker persistence */
export async function scanFileList(
  projectId: string,
  files: File[],
  onProgress?: (count: number) => void
): Promise<RepoFileRecord[]> {
  const results: RepoFileRecord[] = []

  for (const file of files) {
    if (results.length >= MAX_FILES_PER_PROJECT) break

    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
    if (shouldIgnorePath(rel) || !isIndexableFile(file.name)) continue

    const content = await readFileText(file)
    results.push({
      projectId,
      path: rel,
      name: file.name,
      extension: getExtension(file.name),
      size: file.size,
      content: content ?? '',
      indexedAt: Date.now(),
    })
    onProgress?.(results.length)
  }

  return results
}
