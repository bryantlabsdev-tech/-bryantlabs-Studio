import { contentFingerprint } from '@/lib/agent/patch-persistence'
import { readFileFromDisk } from '@/lib/agent/patch-persistence'
import { normalizeErrorSignature } from '@/lib/agent/run-context'
import type { StructuredDiagnostic } from '@/types/agent-run'

export interface ProgressAttemptSnapshot {
  diagnosticSignature: string
  fileFingerprint: string
  changedFileCount: number
  at: number
}

export class RunProgressTracker {
  private readonly attempts: ProgressAttemptSnapshot[] = []

  record(snapshot: Omit<ProgressAttemptSnapshot, 'at'>): void {
    this.attempts.push({ ...snapshot, at: Date.now() })
    if (this.attempts.length > 12) this.attempts.shift()
  }

  /** Same diagnostics + same on-disk file hashes + same changed-file count across last N attempts. */
  isStalled(minRepeats = 2): boolean {
    if (this.attempts.length < minRepeats) return false
    const tail = this.attempts.slice(-minRepeats)
    const first = tail[0]
    return tail.every(
      (a) =>
        a.diagnosticSignature === first.diagnosticSignature &&
        a.fileFingerprint === first.fileFingerprint &&
        a.changedFileCount === first.changedFileCount
    )
  }

  lastSnapshot(): ProgressAttemptSnapshot | undefined {
    return this.attempts[this.attempts.length - 1]
  }
}

export async function fingerprintProjectFiles(
  projectId: string,
  paths: string[]
): Promise<string> {
  const parts: string[] = []
  for (const path of [...new Set(paths)].sort()) {
    const disk = await readFileFromDisk(projectId, path)
    parts.push(`${path}:${disk != null ? contentFingerprint(disk) : 'missing'}`)
  }
  return parts.join('|') || 'no-files'
}

export function diagnosticsSignature(diags: StructuredDiagnostic[]): string {
  return normalizeErrorSignature(diags)
}

export const NO_PROGRESS_USER_MESSAGE =
  'No measurable progress across retries (same errors and unchanged files on disk). Try a different approach or edit manually.'
