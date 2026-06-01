import type { EditRetryMode } from '@/lib/agent/jsx-edit-strategy'
import type { PatchValidationDetail } from '@/lib/agent/patch-validate'
import type { RepoIntelligenceSnapshot } from '@/types/repo-intelligence'
import {
  getRetryStrategyLabel,
  isFullRegenerationStrategy,
} from '@/lib/agent/jsx-edit-strategy'

export interface FailedEditRecord {
  path: string
  strategy: EditRetryMode
  reason: string
  at: number
}

function normPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '')
}

export class AgentWorkingMemory {
  readonly objective: string
  readonly touchedFiles = new Set<string>()
  readonly failedEdits: FailedEditRecord[] = []
  readonly attemptedStrategies = new Map<string, EditRetryMode[]>()
  readonly validationFailures: Array<{ path: string; issues: string[]; at: number }> = []

  private readonly readFiles = new Map<string, number>()
  private planFiles = new Set<string>()

  private currentGoal: string
  private intel: RepoIntelligenceSnapshot | null = null

  constructor(opts: { objective: string; goal?: string; intel?: RepoIntelligenceSnapshot | null }) {
    this.objective = opts.objective
    this.currentGoal = opts.goal ?? opts.objective
    this.intel = opts.intel ?? null
  }

  setIntelligence(intel: RepoIntelligenceSnapshot | null): void {
    this.intel = intel
  }

  setGoal(goal: string): void {
    this.currentGoal = goal
  }

  recordTouch(path: string): void {
    this.touchedFiles.add(normPath(path))
  }

  initPlanFiles(paths: string[]): void {
    this.planFiles = new Set(paths.map(normPath).filter(Boolean))
  }

  recordFileRead(path: string): void {
    this.readFiles.set(normPath(path), Date.now())
    this.recordTouch(path)
  }

  hasReadFile(path: string, maxAgeMs = 10 * 60 * 1000): boolean {
    const t = this.readFiles.get(normPath(path))
    if (t == null) return false
    return Date.now() - t <= maxAgeMs
  }

  getUnreadPlanFiles(maxAgeMs = 10 * 60 * 1000): string[] {
    return [...this.planFiles].filter((p) => !this.hasReadFile(p, maxAgeMs))
  }

  getPlanFiles(): string[] {
    return [...this.planFiles]
  }

  recordFailedEdit(path: string, strategy: EditRetryMode, reason: string): void {
    const n = path.replace(/\\/g, '/')
    this.failedEdits.push({ path: n, strategy, reason, at: Date.now() })
    const list = this.attemptedStrategies.get(n) ?? []
    if (!list.includes(strategy)) list.push(strategy)
    this.attemptedStrategies.set(n, list)
  }

  recordValidationFailure(path: string, details: PatchValidationDetail[]): void {
    const n = path.replace(/\\/g, '/')
    this.validationFailures.push({
      path: n,
      issues: details.map((d) => d.message).slice(0, 5),
      at: Date.now(),
    })
  }

  getAttemptedStrategies(path: string): EditRetryMode[] {
    return this.attemptedStrategies.get(path.replace(/\\/g, '/')) ?? []
  }

  buildPromptBlock(): string {
    const lines: string[] = ['WORKING MEMORY (this run):', `- Goal: ${this.currentGoal.slice(0, 200)}`]

    if (this.touchedFiles.size) {
      lines.push(`- Files touched: ${[...this.touchedFiles].slice(-12).join(', ')}`)
    }
    if (this.failedEdits.length) {
      const recent = this.failedEdits.slice(-4)
      lines.push(
        '- Failed edits (do not repeat same strategy):',
        ...recent.map(
          (f) => `  · ${f.path} [${f.strategy}]: ${f.reason.slice(0, 80)}`
        )
      )
    }
    if (this.validationFailures.length) {
      const last = this.validationFailures[this.validationFailures.length - 1]
      lines.push(`- Last validation: ${last.path} — ${last.issues.join('; ')}`)
    }
    if (this.intel?.hotPaths.length) {
      lines.push(`- Hot files: ${this.intel.hotPaths.slice(0, 6).join(', ')}`)
    }
    if (this.intel?.failingPaths.length) {
      lines.push(`- Failing paths: ${this.intel.failingPaths.slice(0, 6).join(', ')}`)
    }
    const unreadPlan = this.getUnreadPlanFiles()
    if (unreadPlan.length) {
      lines.push(
        `- Plan files (read_file required before edit): ${unreadPlan.slice(0, 8).join(', ')}`
      )
    }

    return lines.join('\n')
  }

  explainStep(opts: {
    tool: string
    path?: string
    strategy?: EditRetryMode
    fileWhy?: string
    planWhy?: string
  }): { why: string; nextHint?: string } {
    const { tool, path, strategy, fileWhy, planWhy } = opts
    const parts: string[] = []

    if (fileWhy) parts.push(fileWhy)
    if (planWhy) parts.push(planWhy)

    const prev = path ? this.failedEdits.filter((f) => f.path === path.replace(/\\/g, '/')) : []
    if (prev.length) {
      parts.push(
        `Previous failure: ${prev[prev.length - 1].strategy} — ${prev[prev.length - 1].reason.slice(0, 60)}`
      )
    }

    if (strategy) {
      parts.push(getRetryStrategyLabel(strategy))
    }

    const why =
      parts.length > 0
        ? parts.join(' · ')
        : tool === 'read_file' && path
          ? `Reading ${path.split('/').pop()} for context`
          : `Running ${tool}`

    const nextHint =
      strategy && tool === 'edit_file'
        ? isFullRegenerationStrategy(strategy)
          ? getRetryStrategyLabel(strategy)
          : 'Prefer find/replace over full rewrites'
        : undefined

    return { why, nextHint }
  }
}
