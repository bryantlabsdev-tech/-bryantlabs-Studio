import type { AgentToolName } from '@/types/tool-loop'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export type ProgressionAction =
  | 'file_created'
  | 'file_read'
  | 'file_edited'
  | 'verification_started'

export interface FileProgressState {
  created: boolean
  readCount: number
  lastReadHash: string | null
  lastReadContent: string | null
  awaitingEdit: boolean
  edited: boolean
}

const MAX_STORED_READ_CHARS = 14_000

export interface ToolLoopProgressionDiagnostics {
  currentStep: number
  currentFile: string | null
  lastAction: string | null
  nextExpectedAction: string | null
  stalled: boolean
  stallReason: string | null
}

interface ActionRecord {
  tool: AgentToolName
  path: string | null
  contentHash: string | null
}

const STAGNATION_REPEAT_LIMIT = 3

/** Fast stable hash for read deduplication (not cryptographic). */
export function hashFileContent(content: string): string {
  let h = 2166136261
  for (let i = 0; i < content.length; i++) {
    h ^= content.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `${content.length}:${h >>> 0}`
}

function normPath(path: string | undefined): string | null {
  if (!path) return null
  const n = normalizeRepoPath(path)
  return n || null
}

function isVerifyCommand(command: string): boolean {
  return /\b(tsc|npm\s+run\s+build|npm\s+run\s+typecheck|vite\s+build|pnpm\s+run\s+build)\b/i.test(
    command
  )
}

export class ToolLoopProgressionTracker {
  private readonly files = new Map<string, FileProgressState>()
  private readonly recentActions: ActionRecord[] = []
  /** Blocked duplicate read_file attempts per path (router fail-fast at 2). */
  private readonly blockedReadCount = new Map<string, number>()
  private step = 0
  private lastAction: string | null = null
  private currentFile: string | null = null
  /** Router-enforced edit target (aligns status line with validator path). */
  private enforcedEditPath: string | null = null
  private readonly lastReadBodies = new Map<string, string>()
  private verificationStarted = false
  stalled = false
  stallReason: string | null = null

  constructor(initialCreatedPaths: string[] = []) {
    for (const p of initialCreatedPaths) {
      this.markFileCreated(p)
    }
  }

  private fileState(path: string): FileProgressState {
    const key = normPath(path)!
    let s = this.files.get(key)
    if (!s) {
      s = {
        created: false,
        readCount: 0,
        lastReadHash: null,
        lastReadContent: null,
        awaitingEdit: false,
        edited: false,
      }
      this.files.set(key, s)
    }
    return s
  }

  /** Pre-read during plan setup — do not count as model read loop. */
  recordPreloadedRead(path: string, content: string): void {
    const key = normPath(path)
    if (!key) return
    const s = this.fileState(key)
    s.readCount += 1
    s.lastReadHash = hashFileContent(content)
    s.lastReadContent = content.slice(0, MAX_STORED_READ_CHARS)
    this.lastReadBodies.set(key, s.lastReadContent)
    s.awaitingEdit = true
    this.currentFile = key
  }

  recordReadContent(path: string, content: string): void {
    const key = normPath(path)
    if (!key || !content) return
    const trimmed = content.slice(0, MAX_STORED_READ_CHARS)
    this.lastReadBodies.set(key, trimmed)
    const s = this.fileState(key)
    s.lastReadContent = trimmed
  }

  getLastReadContent(path: string): string | undefined {
    const key = normPath(path)
    if (!key) return undefined
    return this.lastReadBodies.get(key) ?? this.fileState(key).lastReadContent ?? undefined
  }

  setEnforcedEditPath(path: string): void {
    const key = normPath(path)
    if (!key) return
    this.enforcedEditPath = key
    this.currentFile = key
  }

  getEnforcedEditPath(): string | null {
    return this.enforcedEditPath
  }

  getPrimaryAwaitingEditPath(): string | null {
    if (this.enforcedEditPath) return this.enforcedEditPath
    const awaiting = [...this.files.entries()].filter(([, s]) => s.awaitingEdit && !s.edited)
    if (awaiting.length === 1) return awaiting[0]![0]
    return this.currentFile
  }

  markFileCreated(path: string): void {
    const key = normPath(path)
    if (!key) return
    const s = this.fileState(key)
    s.created = true
  }

  getRunCreatedPaths(): Set<string> {
    const out = new Set<string>()
    for (const [p, s] of this.files) {
      if (s.created) out.add(p)
    }
    return out
  }

  markVerificationStarted(): void {
    this.verificationStarted = true
  }

  recordAfterTool(
    tool: AgentToolName,
    args: Record<string, unknown> | undefined,
    opts: { ok: boolean; contentHash?: string; readContent?: string; command?: string }
  ): void {
    if (!opts.ok) return

    this.step += 1
    const path = normPath(
      typeof args?.path === 'string'
        ? args.path
        : typeof args?.file === 'string'
          ? args.file
          : undefined
    )

    if (tool === 'read_file' && path && opts.contentHash) {
      const s = this.fileState(path)
      s.readCount += 1
      s.lastReadHash = opts.contentHash
      if (opts.readContent) {
        this.recordReadContent(path, opts.readContent)
      }
      s.awaitingEdit = true
      this.currentFile = path
      this.lastAction = `read_file ${path}`
      this.pushAction(tool, path, opts.contentHash)
      return
    }

    if (tool === 'edit_file' && path) {
      const s = this.fileState(path)
      s.awaitingEdit = false
      s.edited = true
      this.clearBlockedReadCount(path)
      this.currentFile = path
      if (this.enforcedEditPath === path) {
        this.enforcedEditPath = null
      }
      this.lastAction = `edit_file ${path}`
      this.pushAction(tool, path, null)
      return
    }

    if (tool === 'run_terminal' && opts.command && isVerifyCommand(opts.command)) {
      this.markVerificationStarted()
      this.lastAction = `verify ${opts.command.slice(0, 60)}`
      this.pushAction(tool, null, null)
      return
    }

    if (tool === 'run_tests') {
      this.markVerificationStarted()
      this.lastAction = 'run_tests'
      this.pushAction(tool, null, null)
      return
    }

    this.lastAction = tool
    this.pushAction(tool, path, null)
  }

  private pushAction(tool: AgentToolName, path: string | null, hash: string | null): void {
    this.recentActions.push({ tool, path, contentHash: hash })
    if (this.recentActions.length > 12) {
      this.recentActions.shift()
    }
    this.detectStagnation()
  }

  private detectStagnation(): void {
    const tail = this.recentActions.slice(-STAGNATION_REPEAT_LIMIT)
    if (tail.length < STAGNATION_REPEAT_LIMIT) return
    const first = tail[0]!
    const allSame = tail.every(
      (a) =>
        a.tool === first.tool &&
        a.path === first.path &&
        a.contentHash === first.contentHash
    )
    if (!allSame) return
    if (first.tool !== 'read_file') return

    this.stalled = true
    this.stallReason = `Repeated ${first.tool} on ${first.path ?? 'unknown'} ${STAGNATION_REPEAT_LIMIT} times without edit_file`
  }

  /**
   * Record a blocked duplicate read_file (awaiting edit).
   * @returns block count for this path (fail-fast when >= 2).
   */
  recordBlockedReadAttempt(path: string): number {
    const key = normPath(path)
    if (!key) return 0
    const next = (this.blockedReadCount.get(key) ?? 0) + 1
    this.blockedReadCount.set(key, next)
    return next
  }

  getBlockedReadCount(path: string): number {
    const key = normPath(path)
    if (!key) return 0
    return this.blockedReadCount.get(key) ?? 0
  }

  /** Clear blocked-read counter after a successful edit on this path. */
  clearBlockedReadCount(path: string): void {
    const key = normPath(path)
    if (!key) return
    this.blockedReadCount.delete(key)
  }

  checkBeforeTool(
    tool: AgentToolName,
    args: Record<string, unknown> | undefined
  ): { ok: true; nextExpected?: string } | { ok: false; message: string; stalled?: boolean } {
    if (this.stalled) {
      return {
        ok: false,
        message: this.stallReason ?? 'Tool loop stalled — replan required',
        stalled: true,
      }
    }

    if (tool !== 'read_file') {
      return { ok: true }
    }

    const path = normPath(
      typeof args?.path === 'string'
        ? args.path
        : typeof args?.file === 'string'
          ? args.file
          : undefined
    )
    if (!path) {
      return { ok: true }
    }

    const s = this.fileState(path)
    if (!s.awaitingEdit || s.readCount === 0) {
      return {
        ok: true,
        nextExpected: s.edited ? 'read_file or verify' : 'read_file then edit_file',
      }
    }

    return {
      ok: false,
      message: `read_file blocked: "${path}" was already read and not edited yet. Next required action: edit_file on this path (or run_tests / npm run build to verify). Do NOT read the same file again without editing.`,
      stalled: this.recentActions.filter(
        (a) => a.tool === 'read_file' && a.path === path
      ).length >= STAGNATION_REPEAT_LIMIT,
    }
  }

  getNextExpectedAction(path?: string | null): string {
    if (this.verificationStarted) return 'done or fix errors from verification'
    const p = path ?? this.currentFile
    if (!p) return 'read_file on target path'
    const s = this.files.get(p)
    if (!s) return 'read_file then edit_file'
    if (s.awaitingEdit) return 'edit_file'
    if (s.edited) return 'edit_file (other files) or run_tests'
    return 'read_file then edit_file'
  }

  getDiagnostics(): ToolLoopProgressionDiagnostics {
    const displayFile = this.getPrimaryAwaitingEditPath() ?? this.currentFile
    return {
      currentStep: this.step,
      currentFile: displayFile,
      lastAction: this.lastAction,
      nextExpectedAction: this.getNextExpectedAction(displayFile),
      stalled: this.stalled,
      stallReason: this.stallReason,
    }
  }

  buildPromptBlock(): string {
    const d = this.getDiagnostics()
    const lines = [
      'TOOL LOOP PROGRESSION:',
      `- Step: ${d.currentStep}`,
      d.currentFile ? `- Current file: ${d.currentFile}` : '',
      d.lastAction ? `- Last action: ${d.lastAction}` : '',
      `- Next expected: ${d.nextExpectedAction ?? 'edit_file'}`,
    ]
    if (this.verificationStarted) {
      lines.push('- Verification started')
    }
    const awaiting = [...this.files.entries()].filter(([, s]) => s.awaitingEdit)
    if (awaiting.length) {
      lines.push(
        `- Awaiting edit_file: ${awaiting.map(([p]) => p).slice(0, 6).join(', ')}`
      )
    }
    if (this.stalled) {
      lines.push(`- STALLED: ${this.stallReason}`)
    }
    return lines.filter(Boolean).join('\n')
  }
}
