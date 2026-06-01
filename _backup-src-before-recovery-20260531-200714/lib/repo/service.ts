import type { RepoMeta } from '@/types/repo'
import { db } from '@/db/database'
import { isGeneratedOrBuildArtifact } from '@/lib/repo/source-quality'
import { buildRepoGraphWithTimeout } from '@/lib/repo/graph'
import {
  DEFAULT_INDEX_TIMEOUT_MS,
  LOG_INDEX_TIMEOUT,
  LOG_INDEX_TIMEOUT_TIMER_STARTED,
  runTimedStage,
  type TimedStageLogHooks,
} from '@/lib/agent/agent-stage-timeout'
import { buildSymbolGraph } from '@/lib/semantic/symbolGraph'
import { scheduleRepoIntelligenceRefresh } from '@/lib/agent/repo-intelligence'
import { scheduleSemanticIndexBuild } from '@/lib/repo/semantic-index'
import { getActiveTierConfig } from '@/store/usePerformanceStore'
import { usePerformanceStore } from '@/store/usePerformanceStore'
import { scanDirectoryHandle, scanFileList } from '@/lib/repo/scanner'
import {
  ensureReadPermission,
  getRepoHandle,
  pickFolderViaInput,
  pickProjectFolder,
  saveRepoHandle,
  isDirectoryPickerSupported,
} from '@/lib/repo/handles'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'

export async function purgeGeneratedFiles(projectId: string): Promise<number> {
  const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
  const generatedIds = files
    .filter((f) => isGeneratedOrBuildArtifact(f.path))
    .map((f) => f.id!)
    .filter((id) => id !== undefined)

  if (generatedIds.length > 0) {
    await db.repoFiles.bulkDelete(generatedIds)
  }
  return generatedIds.length
}

export async function clearRepoIndex(projectId: string): Promise<void> {
  await db.transaction('rw', db.repoFiles, db.repoMeta, db.repoHandles, db.repoGraph, async () => {
    await db.repoFiles.where('projectId').equals(projectId).delete()
    await db.repoMeta.delete(projectId)
    await db.repoHandles.delete(projectId)
    await db.repoGraph.delete(projectId)
  })
  await db.repoEmbeddings.where('projectId').equals(projectId).delete()
  await db.repoIntelligence.delete(projectId)
}

export async function saveRepoIndex(
  projectId: string,
  folderName: string,
  files: Awaited<ReturnType<typeof scanDirectoryHandle>>,
  hasPersistedHandle: boolean
): Promise<RepoMeta> {
  const sourceOnly = files.filter((f) => !isGeneratedOrBuildArtifact(f.path))

  await db.transaction('rw', db.repoFiles, db.repoMeta, async () => {
    await db.repoFiles.where('projectId').equals(projectId).delete()
    const BATCH = 200
    for (let i = 0; i < sourceOnly.length; i += BATCH) {
      await db.repoFiles.bulkAdd(sourceOnly.slice(i, i + BATCH))
    }
    const meta: RepoMeta = {
      projectId,
      folderName,
      fileCount: sourceOnly.length,
      indexedAt: Date.now(),
      status: 'ready',
      hasPersistedHandle,
    }
    await db.repoMeta.put(meta)
  })

  const tierCfg = getActiveTierConfig()
  const graphStart = Date.now()
  if (tierCfg.buildRepoGraphOnIndex) {
    await buildRepoGraphWithTimeout(projectId)
    usePerformanceStore.getState().setIndexBuildMs(Date.now() - graphStart)
    usePerformanceStore.getState().setCacheStatus('Graph built')
  } else {
    usePerformanceStore.getState().setCacheStatus('Index cached (graph on demand)')
  }
  if (tierCfg.autoSymbolIndex) {
    void buildSymbolGraph(projectId).catch(() => {})
  }
  scheduleRepoIntelligenceRefresh(projectId, 300)
  scheduleSemanticIndexBuild(projectId)
  return (await db.repoMeta.get(projectId))!
}

export async function indexProjectFromPicker(
  projectId: string,
  onProgress?: (count: number) => void
): Promise<RepoMeta> {
  const handle = await pickProjectFolder()
  if (!handle) throw new Error('Folder selection cancelled')

  const ok = await ensureReadPermission(handle)
  if (!ok) throw new Error('Read permission denied for folder')

  await db.repoMeta.put({
    projectId,
    folderName: handle.name,
    fileCount: 0,
    indexedAt: Date.now(),
    status: 'scanning',
    hasPersistedHandle: true,
  })

  await saveRepoHandle(projectId, handle)

  const files = await scanDirectoryHandle(projectId, handle, onProgress)
  return saveRepoIndex(projectId, handle.name, files, true)
}

export async function indexProjectFromInput(
  projectId: string,
  onProgress?: (count: number) => void
): Promise<RepoMeta> {
  const picked = await pickFolderViaInput()
  if (!picked) throw new Error('Folder selection cancelled')

  await db.repoMeta.put({
    projectId,
    folderName: picked.folderName,
    fileCount: 0,
    indexedAt: Date.now(),
    status: 'scanning',
    hasPersistedHandle: false,
  })

  const files = await scanFileList(projectId, picked.files, onProgress)
  return saveRepoIndex(projectId, picked.folderName, files, false)
}

/** Index from Electron-linked disk path (no File System Access handle). */
export async function indexProjectFromElectronDisk(
  projectId: string,
  folderPath: string,
  onProgress?: (count: number) => void
): Promise<RepoMeta> {
  const api = getElectronAPI()
  if (!api?.scanRepoDisk) {
    throw new Error('Disk scan requires the desktop app')
  }

  const folderName = folderPath.split(/[/\\]/).filter(Boolean).pop() ?? 'project'

  await db.repoMeta.put({
    projectId,
    folderName,
    fileCount: 0,
    indexedAt: Date.now(),
    status: 'scanning',
    hasPersistedHandle: false,
  })

  const res = await api.scanRepoDisk(projectId)
  if (!res.ok || !res.files) {
    throw new Error(res.error ?? 'Failed to scan project folder')
  }

  let count = 0
  const files = res.files.map((f) => {
    count++
    if (onProgress && count % 25 === 0) onProgress(count)
    return f
  })
  onProgress?.(files.length)

  return saveRepoIndex(projectId, res.folderName ?? folderName, files, false)
}

async function rescanProjectRepoInner(
  projectId: string,
  onProgress?: (count: number) => void
): Promise<RepoMeta> {
  if (isElectronDesktop()) {
    const api = getElectronAPI()
    const { path: diskPath } = await api!.getRepoPath(projectId)
    if (diskPath) {
      return indexProjectFromElectronDisk(projectId, diskPath, onProgress)
    }
  }

  const handle = await getRepoHandle(projectId)
  if (handle) {
    const ok = await ensureReadPermission(handle)
    if (!ok) throw new Error('Read permission denied — re-select the folder')

    await db.repoMeta.put({
      projectId,
      folderName: handle.name,
      fileCount: 0,
      indexedAt: Date.now(),
      status: 'scanning',
      hasPersistedHandle: true,
    })

    const files = await scanDirectoryHandle(projectId, handle, onProgress)
    return saveRepoIndex(projectId, handle.name, files, true)
  }

  if (isDirectoryPickerSupported()) {
    return indexProjectFromPicker(projectId, onProgress)
  }
  return indexProjectFromInput(projectId, onProgress)
}

export async function rescanProjectRepo(
  projectId: string,
  onProgress?: (count: number) => void,
  hooks?: TimedStageLogHooks
): Promise<RepoMeta> {
  return runTimedStage({
    stage: 'rescanProjectRepo',
    timeoutMs: DEFAULT_INDEX_TIMEOUT_MS,
    timerStartedLog: LOG_INDEX_TIMEOUT_TIMER_STARTED,
    timeoutLog: LOG_INDEX_TIMEOUT,
    timeoutCode: 'index_timeout',
    onLog: hooks?.onLog,
    run: () => rescanProjectRepoInner(projectId, onProgress),
  })
}

export async function selectAndIndexProject(
  projectId: string,
  onProgress?: (count: number) => void
): Promise<RepoMeta> {
  if (isDirectoryPickerSupported()) {
    return indexProjectFromPicker(projectId, onProgress)
  }
  return indexProjectFromInput(projectId, onProgress)
}

export async function loadAllRepoMeta(): Promise<Record<string, RepoMeta>> {
  const rows = await db.repoMeta.toArray()
  return Object.fromEntries(rows.map((m) => [m.projectId, m]))
}

/** Remove build artifacts from an existing index without full rescan */
export async function cleanupGeneratedFromIndex(projectId: string): Promise<number> {
  const removed = await purgeGeneratedFiles(projectId)
  const count = await db.repoFiles.where('projectId').equals(projectId).count()
  const meta = await db.repoMeta.get(projectId)
  if (meta) {
    await db.repoMeta.put({ ...meta, fileCount: count, indexedAt: Date.now() })
  }
  if (count > 0) {
    const tierCfg = getActiveTierConfig()
    if (tierCfg.buildRepoGraphOnIndex) {
      await buildRepoGraphWithTimeout(projectId)
    }
    if (tierCfg.autoSymbolIndex) {
      void buildSymbolGraph(projectId).catch(() => {})
    }
  }
  return removed
}
