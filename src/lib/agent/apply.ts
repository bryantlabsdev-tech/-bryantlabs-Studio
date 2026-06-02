import type { AgentPatch } from '@/types/agent'
import type { AgentFileBackup } from '@/types/agent'
import { assertPatchSafe } from '@/lib/agent/safety'
import { db } from '@/db/database'
import { getRepoHandle, ensureReadPermission } from '@/lib/repo/handles'
import { generateId } from '@/lib/utils'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { LOCAL_FIRST_ENFORCED } from '@/config/local-first'
import { ELECTRON_WRITE_REQUIRED_MESSAGE } from '@/lib/local-runtime'
import {
  formatRegenerationValidationFailure,
  resolvePatchValidationMode,
  resolveValidationOptionsFromContext,
  validatePatchBatch,
} from '@/lib/agent/patch-validate'
import {
  isFullRegenerationStrategy,
  type EditRetryMode,
} from '@/lib/agent/jsx-edit-strategy'
import { assertPatchesPersisted, PatchPersistenceError } from '@/lib/agent/patch-persistence'
import { refreshWorkspaceAfterPatchApply } from '@/lib/agent/patch-review'
import { incrementalReindexFiles } from '@/lib/agent/repo-intelligence/index-cache'
import {
  filterPatchesByConstraints,
  type EditConstraintPolicy,
} from '@/lib/agent/edit-constraints'

export { PatchPersistenceError } from '@/lib/agent/patch-persistence'

/** Prefer full_regeneration when any patch was produced by escalation / full-file rewrite. */
export function inferEditStrategyFromPatches(
  patches: AgentPatch[]
): EditRetryMode | undefined {
  if (
    patches.some(
      (p) =>
        p.kind === 'full_file' || isFullRegenerationStrategy(p.producedByStrategy)
    )
  ) {
    return 'full_regeneration'
  }
  return patches.find((p) => p.producedByStrategy)?.producedByStrategy
}

export interface ApplyPatchesOptions {
  /** Pass run objective so calculator / broad rewrites pass apply-time validation. */
  objective?: string
  /** Tool-loop strategy — full_regeneration uses regeneration validation at apply. */
  editStrategy?: EditRetryMode
  /** Invalidate index + bump preview after successful writes (default true). */
  refreshWorkspace?: boolean
  /** Verify disk matches patch content after write (default true). */
  verifyPersistence?: boolean
  /** Block patches that violate NL/path constraints from the user prompt. */
  constraintPolicy?: EditConstraintPolicy
}

export interface ApplyPatchesResult {
  batchId: string
  changedPaths: string[]
}

interface ApplyPatchesTransactionResult extends ApplyPatchesResult {
  backups: AgentFileBackup[]
}

async function getFileHandle(
  root: FileSystemDirectoryHandle,
  relativePath: string,
  create: boolean
): Promise<FileSystemFileHandle> {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean)
  let dir = root
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i], { create })
  }
  return dir.getFileHandle(parts[parts.length - 1], { create })
}

async function rollbackElectronPatchSet(
  projectId: string,
  patches: AgentPatch[]
): Promise<void> {
  const api = getElectronAPI()
  if (!api?.writeFile) return

  for (const patch of [...patches].reverse()) {
    try {
      if (patch.action === 'create') {
        if (api.deleteFile) {
          await api.deleteFile(projectId, patch.path)
        }
        continue
      }
      if (patch.beforeContent == null) continue
      await api.writeFile(projectId, patch.path, patch.beforeContent)
    } catch {
      // Best-effort rollback: keep original apply error as primary failure.
    }
  }
}

async function rollbackFileSystemPatchSet(
  root: FileSystemDirectoryHandle,
  patches: AgentPatch[]
): Promise<void> {
  for (const patch of [...patches].reverse()) {
    try {
      if (patch.action === 'create') {
        const parts = patch.path.replace(/\\/g, '/').split('/').filter(Boolean)
        const fileName = parts.pop()
        if (!fileName) continue
        let dir = root
        for (const part of parts) {
          dir = await dir.getDirectoryHandle(part)
        }
        await dir.removeEntry(fileName)
        continue
      }
      if (patch.beforeContent == null) continue
      const handle = await getFileHandle(root, patch.path, true)
      const writable = await handle.createWritable()
      await writable.write(patch.beforeContent)
      await writable.close()
    } catch {
      // Best-effort rollback: keep original apply error as primary failure.
    }
  }
}

async function applyPatchesViaElectron(
  projectId: string,
  sessionId: string,
  patches: AgentPatch[]
): Promise<ApplyPatchesTransactionResult> {
  const api = getElectronAPI()
  if (!api?.writeFile) {
    throw new Error('Desktop file API unavailable — restart the Electron app.')
  }

  const { path: repoPath } = await api.getRepoPath(projectId)
  if (!repoPath) {
    throw new Error('No project folder on disk — create or link a repository first.')
  }

  const batchId = generateId()
  const changedPaths: string[] = []
  const backups: AgentFileBackup[] = []
  const appliedPatches: AgentPatch[] = []

  try {
    for (const patch of patches) {
      assertPatchSafe(patch.path)

      if (patch.action === 'delete') {
        if (patch.beforeContent != null) {
          backups.push({
            batchId,
            sessionId,
            path: patch.path,
            content: patch.beforeContent,
            createdAt: Date.now(),
          })
        }
        if (api.deleteFile) {
          const del = await api.deleteFile(projectId, patch.path)
          if (!del.ok) throw new Error(del.error ?? `Failed to delete ${patch.path}`)
        }
        changedPaths.push(patch.path)
        appliedPatches.push(patch)
        continue
      }

      if (patch.beforeContent != null) {
        backups.push({
          batchId,
          sessionId,
          path: patch.path,
          content: patch.beforeContent,
          createdAt: Date.now(),
        })
      }

      const write = await api.writeFile(projectId, patch.path, patch.content)
      if (!write.ok) {
        throw new Error(write.error ?? `Failed to write ${patch.path}`)
      }
      changedPaths.push(patch.path)
      appliedPatches.push(patch)
    }
  } catch (error) {
    await rollbackElectronPatchSet(projectId, appliedPatches)
    throw error
  }

  return { batchId, changedPaths, backups }
}

async function applyPatchesViaFileSystem(
  _projectId: string,
  sessionId: string,
  patches: AgentPatch[],
  root: FileSystemDirectoryHandle
): Promise<ApplyPatchesTransactionResult> {
  const batchId = generateId()
  const changedPaths: string[] = []
  const backups: AgentFileBackup[] = []
  const appliedPatches: AgentPatch[] = []

  try {
    for (const patch of patches) {
      assertPatchSafe(patch.path)

      if (patch.action === 'delete') {
        if (patch.beforeContent != null) {
          backups.push({
            batchId,
            sessionId,
            path: patch.path,
            content: patch.beforeContent,
            createdAt: Date.now(),
          })
        }
        const parts = patch.path.replace(/\\/g, '/').split('/').filter(Boolean)
        const fileName = parts.pop()!
        let dir = root
        for (const part of parts) {
          dir = await dir.getDirectoryHandle(part)
        }
        await dir.removeEntry(fileName)
        changedPaths.push(patch.path)
        appliedPatches.push(patch)
        continue
      }

      if (patch.beforeContent != null) {
        backups.push({
          batchId,
          sessionId,
          path: patch.path,
          content: patch.beforeContent,
          createdAt: Date.now(),
        })
      }

      const handle = await getFileHandle(root, patch.path, patch.action === 'create')
      const writable = await handle.createWritable()
      await writable.write(patch.content)
      await writable.close()
      changedPaths.push(patch.path)
      appliedPatches.push(patch)
    }
  } catch (error) {
    await rollbackFileSystemPatchSet(root, appliedPatches)
    throw error
  }

  return { batchId, changedPaths, backups }
}

export async function applyPatchesToRepo(
  projectId: string,
  sessionId: string,
  patches: AgentPatch[],
  options?: ApplyPatchesOptions
): Promise<ApplyPatchesResult> {
  const refreshWorkspace = options?.refreshWorkspace !== false
  const verifyPersistence = options?.verifyPersistence !== false

  const editStrategy =
    options?.editStrategy ?? inferEditStrategyFromPatches(patches)

  let toApply = patches
  if (options?.constraintPolicy) {
    const { patches: kept, blocked } = filterPatchesByConstraints(
      patches,
      options.constraintPolicy
    )
    if (blocked.length > 0) {
      throw new Error(
        `Patch apply blocked by user constraints: ${blocked.join(', ')}`
      )
    }
    toApply = kept
  }

  const { valid, rejected } = validatePatchBatch(toApply, {
    objective: options?.objective,
    editStrategy,
  })
  if (rejected.length > 0) {
    const first = rejected[0]
    const patch = toApply.find((p) => p.path === first?.path) ?? toApply[0]
    const mode =
      patch != null
        ? resolvePatchValidationMode(
            patch,
            resolveValidationOptionsFromContext(patch, {
              objective: options?.objective,
              editStrategy: options?.editStrategy,
            })
          )
        : null
    const msg =
      mode?.mode === 'regeneration' && first
        ? formatRegenerationValidationFailure(first.path, first.details)
        : `Patch batch rejected to avoid partial apply:\n${rejected.map((r) => `${r.path}: ${r.message}`).join('\n')}`
    throw new Error(msg)
  }
  patches = valid
  if (!patches.length) {
    throw new Error('No valid patches to apply after validation')
  }

  let result: ApplyPatchesTransactionResult
  let appliedPatchesForRollback = patches

  if (isElectronDesktop()) {
    const api = getElectronAPI()
    if (api) {
      const { path } = await api.getRepoPath(projectId)
      if (path) {
        result = await applyPatchesViaElectron(projectId, sessionId, patches)
      } else {
        throw new Error('No project folder on disk — create or link a repository first.')
      }
    } else {
      throw new Error('Desktop file API unavailable — restart the Electron app.')
    }
  } else if (LOCAL_FIRST_ENFORCED) {
    throw new Error(ELECTRON_WRITE_REQUIRED_MESSAGE)
  } else {
    const root = await getRepoHandle(projectId)
    if (!root) {
      throw new Error('No linked folder — re-select repository folder first.')
    }
    const ok = await ensureReadPermission(root)
    if (!ok) {
      throw new Error('Folder permission denied — re-select the project folder.')
    }
    result = await applyPatchesViaFileSystem(projectId, sessionId, patches, root)
  }

  try {
    if (verifyPersistence) {
      try {
        await assertPatchesPersisted(projectId, patches)
      } catch (e) {
        if (e instanceof PatchPersistenceError) throw e
        throw new PatchPersistenceError(
          e instanceof Error ? e.message : 'Persistence verification failed',
          []
        )
      }
    }

    if (result.backups.length > 0) {
      await db.agentBackups.bulkAdd(result.backups)
    }

    void incrementalReindexFiles(projectId, result.changedPaths)

    if (refreshWorkspace) {
      await refreshWorkspaceAfterPatchApply(projectId, result.changedPaths)
    }
  } catch (error) {
    if (isElectronDesktop()) {
      await rollbackElectronPatchSet(projectId, appliedPatchesForRollback)
    } else if (!LOCAL_FIRST_ENFORCED) {
      const root = await getRepoHandle(projectId)
      if (root) {
        await rollbackFileSystemPatchSet(root, appliedPatchesForRollback)
      }
    }
    throw error
  }

  return { batchId: result.batchId, changedPaths: result.changedPaths }
}

export async function undoLastPatchBatch(
  projectId: string,
  batchId: string
): Promise<string[]> {
  if (isElectronDesktop()) {
    const api = getElectronAPI()
    const { path } = (await api?.getRepoPath(projectId)) ?? { path: null }
    if (path && api?.writeFile) {
      const backups = await db.agentBackups.where('batchId').equals(batchId).toArray()
      const restored: string[] = []
      for (const b of backups) {
        assertPatchSafe(b.path)
        const write = await api.writeFile(projectId, b.path, b.content)
        if (!write.ok) throw new Error(write.error ?? `Undo failed for ${b.path}`)
        restored.push(b.path)
      }
      return restored
    }
  }

  const root = await getRepoHandle(projectId)
  if (!root) throw new Error('No linked folder for undo.')

  const backups = await db.agentBackups.where('batchId').equals(batchId).toArray()
  const restored: string[] = []

  for (const b of backups) {
    assertPatchSafe(b.path)
    const handle = await getFileHandle(root, b.path, true)
    const writable = await handle.createWritable()
    await writable.write(b.content)
    await writable.close()
    restored.push(b.path)
  }

  return restored
}
