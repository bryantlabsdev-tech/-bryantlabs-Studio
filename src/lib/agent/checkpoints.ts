import { db } from '@/db/database'
import type { AgentCheckpoint } from '@/types/agent-run'
import type { AgentPatch } from '@/types/agent'
import { generateId } from '@/lib/utils'
import { loadFileContentFromIndex } from '@/lib/agent/patch'

export async function createPrePatchCheckpoint(
  runId: string,
  sessionId: string,
  projectId: string,
  paths: string[]
): Promise<AgentCheckpoint> {
  const unique = [...new Set(paths)].slice(0, 12)
  const fileSnapshots: { path: string; content: string }[] = []

  for (const path of unique) {
    const content = await loadFileContentFromIndex(projectId, path)
    if (content != null) {
      fileSnapshots.push({ path, content })
    }
  }

  const checkpoint: AgentCheckpoint = {
    id: generateId(),
    runId,
    sessionId,
    label: 'pre-patch',
    fileSnapshots,
    createdAt: Date.now(),
  }

  await db.agentCheckpoints.add(checkpoint)
  return checkpoint
}

export async function createPostApplyCheckpoint(
  runId: string,
  sessionId: string,
  batchId: string,
  patches: AgentPatch[]
): Promise<AgentCheckpoint> {
  const checkpoint: AgentCheckpoint = {
    id: generateId(),
    runId,
    sessionId,
    label: 'post-apply',
    batchId,
    fileSnapshots: patches
      .filter((p) => p.beforeContent != null)
      .map((p) => ({ path: p.path, content: p.beforeContent! })),
    createdAt: Date.now(),
  }
  await db.agentCheckpoints.add(checkpoint)
  return checkpoint
}

export async function listCheckpointsForRun(runId: string): Promise<AgentCheckpoint[]> {
  return db.agentCheckpoints.where('runId').equals(runId).sortBy('createdAt')
}

export async function restoreCheckpoint(
  projectId: string,
  checkpoint: AgentCheckpoint
): Promise<string[]> {
  if (checkpoint.batchId) {
    const { undoLastPatchBatch } = await import('@/lib/agent/apply')
    return undoLastPatchBatch(projectId, checkpoint.batchId)
  }

  const root = await import('@/lib/repo/handles').then((m) => m.getRepoHandle(projectId))
  if (!root) throw new Error('No linked folder for checkpoint restore')

  const { assertPatchSafe } = await import('@/lib/agent/safety')
  const restored: string[] = []

  for (const snap of checkpoint.fileSnapshots) {
    assertPatchSafe(snap.path)
    const parts = snap.path.replace(/\\/g, '/').split('/').filter(Boolean)
    let dir = root
    for (let i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: true })
    }
    const handle = await dir.getFileHandle(parts[parts.length - 1], { create: true })
    const writable = await handle.createWritable()
    await writable.write(snap.content)
    await writable.close()
    restored.push(snap.path)
  }

  return restored
}
