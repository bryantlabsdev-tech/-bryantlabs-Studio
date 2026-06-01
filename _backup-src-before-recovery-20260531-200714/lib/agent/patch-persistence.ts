import type { AgentPatch } from '@/types/agent'
import { readProjectFile } from '@/lib/ide/files'

export class PatchPersistenceError extends Error {
  failures: string[]

  constructor(message: string, failures: string[]) {
    super(message)
    this.name = 'PatchPersistenceError'
    this.failures = failures
  }
}

function normContent(s: string): string {
  return s.replace(/\r\n/g, '\n')
}

/** FNV-1a hash for quick before/after comparison (not cryptographic). */
export function contentFingerprint(content: string): string {
  let h = 2166136261
  const s = normContent(content)
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16)
}

export async function readFileFromDisk(
  projectId: string,
  path: string
): Promise<string | null> {
  const res = await readProjectFile(projectId, path)
  return res.ok && res.content != null ? res.content : null
}

/** True when disk content matches the patch payload. */
export async function patchContentMatchesDisk(
  projectId: string,
  patch: AgentPatch
): Promise<boolean> {
  if (patch.action === 'delete') return true
  const disk = await readFileFromDisk(projectId, patch.path)
  if (disk == null) return false
  return normContent(disk) === normContent(patch.content)
}

/**
 * After apply: ensure disk reflects patch content and is not unchanged from beforeContent.
 */
export async function assertPatchesPersisted(
  projectId: string,
  patches: AgentPatch[]
): Promise<void> {
  const failures: string[] = []

  for (const patch of patches) {
    if (patch.action === 'delete') continue

    const disk = await readFileFromDisk(projectId, patch.path)
    if (disk == null) {
      failures.push(`${patch.path}: could not read file from disk after apply`)
      continue
    }

    const expected = normContent(patch.content)
    const actual = normContent(disk)
    if (actual !== expected) {
      failures.push(
        `${patch.path}: disk content does not match patch (expected ${expected.length} chars, got ${actual.length})`
      )
      continue
    }

    const before = patch.beforeContent ?? ''
    if (before && actual === normContent(before) && expected !== normContent(before)) {
      failures.push(
        `${patch.path}: file on disk unchanged after apply (same as pre-edit content)`
      )
    }
  }

  if (failures.length) {
    throw new PatchPersistenceError(
      `Patch persistence verification failed:\n${failures.map((f) => `- ${f}`).join('\n')}`,
      failures
    )
  }
}
