import { db } from '@/db/database'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { getActiveTierConfig } from '@/store/usePerformanceStore'

const LAZY_READ_CHARS = 32_000

export async function readProjectFile(
  projectId: string,
  path: string
): Promise<{ ok: boolean; content?: string; error?: string }> {
  const api = getElectronAPI()
  if (isElectronDesktop() && api) {
    return api.readFile(projectId, path)
  }
  const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
  const match = files.find((f) => f.path === path || f.path.replace(/\\/g, '/') === path)
  if (!match) return { ok: false, error: 'File not in index — rescan repository' }
  const tier = getActiveTierConfig()
  const maxChars = tier.tier === 'deep' ? 96_000 : tier.tier === 'balanced' ? 64_000 : LAZY_READ_CHARS
  const content =
    match.content.length > maxChars
      ? match.content.slice(0, maxChars) + '\n/* …truncated for performance — open full file in editor */'
      : match.content
  return { ok: true, content }
}

export async function writeProjectFile(
  projectId: string,
  path: string,
  content: string
): Promise<{ ok: boolean; error?: string }> {
  const api = getElectronAPI()
  if (isElectronDesktop() && api) {
    const res = await api.writeFile(projectId, path, content)
    if (res.ok) {
      const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
      const match = files.find((f) => f.path === path)
      if (match?.id) {
        await db.repoFiles.update(match.id, { content, indexedAt: Date.now() })
      }
    }
    return res
  }
  return { ok: false, error: 'Save to disk requires BryantLabs Agent desktop app' }
}
