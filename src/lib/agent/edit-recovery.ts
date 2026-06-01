import type { FileEditPolicyResolution } from '@/lib/agent/edit-policy-resolver'
import {
  buildTargetedTsValidationFailureMessage,
  parseTargetedRepairContext,
} from '@/lib/agent/targeted-surgical-edit'
import type { PatchValidationDetail } from '@/lib/agent/patch-validate'
import { writeProjectFile } from '@/lib/ide/files'
import {
  buildJsxRecoveryInstructions,
  compareStrategyRank,
  getEditRetryMode,
  getRetryStrategyLabel,
  hasInlineStyleObject,
  isFullRegenerationStrategy,
  isReactFile,
  SURGICAL_STRATEGY_ORDER,
  type EditRetryMode,
} from '@/lib/agent/jsx-edit-strategy'
import {
  isBroadRebuildForFile,
  isBroadUiRebuildIntent,
  isCalculatorTemplateIntent,
} from '@/lib/agent/jsx-task-intent'
import { JSX_VALIDATION_ESCAPE_THRESHOLD } from '@/lib/agent/jsx-full-regeneration'
import { resolveRegenerationTarget } from '@/lib/agent/full-regeneration/target'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import type { CssValidationIssue } from '@/lib/agent/full-regeneration/css-validate'
import { cssErrorSignature } from '@/lib/agent/full-regeneration/css-validate'

export const MAX_EDIT_VALIDATION_RETRIES = 3

export interface EditStrategySnapshot {
  current: EditRetryMode
  attempted: EditRetryMode[]
  retryCount: number
  jsxFailures: number
  patchBuildFailures: number
  allowFullRewrite: boolean
  broadRebuild: boolean
  fullRewriteAttempted: boolean
  escalationHistory: string[]
}

const JSX_ISSUE_CODES = new Set([
  'jsx_unbalanced',
  'tsx_parse_error',
  'diff_too_large',
  'duplicate_props',
  'unbalanced_fragment',
  'unbalanced_parens',
  'unbalanced_braces',
  'duplicate_react_key',
])

export function isJsxRelatedValidationFailure(details: PatchValidationDetail[]): boolean {
  return details.some((d) => JSX_ISSUE_CODES.has(d.code))
}

export function validationErrorSignature(details: PatchValidationDetail[]): string {
  return details
    .map((d) => `${d.code}:${d.line ?? 0}`)
    .sort()
    .join('|')
}

/** Per-file edit attempt tracking for validation recovery. */
export class EditRetryTracker {
  private readonly retries = new Map<string, number>()
  private readonly patchBuildFailuresTotal = new Map<string, number>()
  private readonly patchBuildFailuresByKey = new Map<string, Map<string, number>>()
  private readonly snapshots = new Map<string, string>()
  private readonly fileContent = new Map<string, string>()
  private readonly attemptedModes = new Map<string, EditRetryMode[]>()
  /** Single source of truth — never downgrades until resetFile on success */
  private readonly currentStrategy = new Map<string, EditRetryMode>()
  private readonly escalationHistory = new Map<string, string[]>()
  private readonly regionFailures = new Map<string, Map<string, number>>()
  private readonly lastFindLengths = new Map<string, number>()
  private readonly jsxValidationFailures = new Map<string, number>()
  private readonly errorSignatures = new Map<string, Map<string, number>>()
  /** Targeted TS repair: find+replace miss count per diagnostic signature */
  private readonly targetedFindMisses = new Map<string, Map<string, number>>()
  private readonly cssErrorSignatures = new Map<string, Map<string, number>>()
  /** CSS edits with find but missing replace — loop guard before patch build. */
  private readonly cssFindWithoutReplaceFailures = new Map<string, number>()
  /** Targeted repair: model sent fullContent despite surgical-only policy. */
  private readonly targetedFullContentAttempts = new Map<string, number>()
  private readonly fullRewriteAttempted = new Set<string>()
  /** Build-error repair — surgical patches only, no full regeneration. */
  private targetedErrorRepair = false
  /** When set, full_regeneration is never chosen (localized TS errors). */
  private blockFullRegeneration = false

  setTargetedErrorRepairMode(enabled: boolean): void {
    this.targetedErrorRepair = enabled
  }

  isTargetedErrorRepairMode(): boolean {
    return this.targetedErrorRepair
  }

  setBlockFullRegeneration(blocked: boolean): void {
    this.blockFullRegeneration = blocked
  }

  isFullRegenerationBlocked(): boolean {
    return this.blockFullRegeneration || this.targetedErrorRepair
  }

  recordTargetedFullContentAttempt(path: string): number {
    const norm = path.replace(/\\/g, '/')
    const n = (this.targetedFullContentAttempts.get(norm) ?? 0) + 1
    this.targetedFullContentAttempts.set(norm, n)
    return n
  }

  getTargetedFullContentAttempts(path: string): number {
    return this.targetedFullContentAttempts.get(path.replace(/\\/g, '/')) ?? 0
  }

  snapshotBeforeEdit(path: string, content: string): void {
    const norm = path.replace(/\\/g, '/')
    if (!this.snapshots.has(norm)) {
      this.snapshots.set(norm, content)
    }
    this.fileContent.set(norm, content)
  }

  getBeforeContent(path: string): string | undefined {
    return this.fileContent.get(path.replace(/\\/g, '/'))
  }

  getRetryMode(path: string): EditRetryMode {
    return this.getCurrentStrategy(path)
  }

  getStrategyLabel(path: string): string {
    return getRetryStrategyLabel(this.getCurrentStrategy(path))
  }

  /** @deprecated Use lockStrategy / getCurrentStrategy */
  setActiveStrategy(path: string, mode: EditRetryMode): void {
    this.lockStrategy(path, mode)
  }

  /** @deprecated Use getCurrentStrategy */
  getActiveStrategy(path: string): EditRetryMode | undefined {
    return this.currentStrategy.get(path.replace(/\\/g, '/'))
  }

  getCurrentStrategy(path: string): EditRetryMode {
    const norm = path.replace(/\\/g, '/')
    return this.currentStrategy.get(norm) ?? 'surgical_replace'
  }

  /** Escalate only — never downgrade mid-run. */
  lockStrategy(path: string, mode: EditRetryMode, reason?: string): EditRetryMode {
    const norm = path.replace(/\\/g, '/')
    const prev = this.currentStrategy.get(norm)
    if (prev && compareStrategyRank(mode, prev) < 0) {
      return prev
    }
    this.currentStrategy.set(norm, mode)
    if (reason) {
      const hist = this.escalationHistory.get(norm) ?? []
      hist.push(`${mode}: ${reason}`)
      this.escalationHistory.set(norm, hist.slice(-12))
    }
    return this.currentStrategy.get(norm)!
  }

  /** Pick next surgical mode — never repeat a mode that already failed on this file. */
  pickNextSurgicalMode(path: string): EditRetryMode {
    const norm = path.replace(/\\/g, '/')
    const attempted = this.attemptedModes.get(norm) ?? []
    for (const mode of SURGICAL_STRATEGY_ORDER) {
      if (!attempted.includes(mode)) return mode
    }
    return 'minimal_incremental'
  }

  /** @deprecated Use pickNextSurgicalMode or resolveEffectiveStrategy */
  getNextStrategy(path: string): EditRetryMode {
    return this.pickNextSurgicalMode(path)
  }

  /**
   * Resolve execution strategy for this edit_file attempt (single source of truth).
   * Locks result so later steps cannot silently revert to surgical.
   */
  resolveEffectiveStrategy(
    path: string,
    objective: string | undefined,
    args: Record<string, unknown>
  ): EditRetryMode {
    const norm = path.replace(/\\/g, '/')

    if (this.isFullRegenerationBlocked()) {
      const surgical = this.pickNextSurgicalMode(path)
      return this.lockStrategy(path, surgical, 'targeted TS repair — no full regen')
    }

    const locked = this.currentStrategy.get(norm)
    if (locked && isFullRegenerationStrategy(locked) && !this.blockFullRegeneration) {
      return locked
    }

    const broad = isBroadRebuildForFile(path, objective)
    const jsxCount = this.getJsxValidationCount(path)
    const retries = this.getRetryCount(path)
    const patchFails = this.getPatchBuildFailureTotal(path)
    const before = this.getBeforeContent(path) ?? ''

    if (isReactFile(path) && hasInlineStyleObject(before)) {
      return this.lockStrategy(
        path,
        'full_regeneration',
        'inline style object detected (style={{...}})'
      )
    }

    if (!this.blockFullRegeneration && this.shouldOfferFullRewrite(path, objective)) {
      return this.lockStrategy(path, 'full_regeneration', 'jsx escape threshold')
    }

    if (
      !this.blockFullRegeneration &&
      broad &&
      (jsxCount >= 1 || retries >= 1 || patchFails >= 1)
    ) {
      return this.lockStrategy(path, 'full_regeneration', 'broad rebuild after failure')
    }

    const modelFull =
      args.allowFullRewrite === true &&
      typeof args.fullContent === 'string' &&
      args.fullContent.trim().length > 0
    if (!this.blockFullRegeneration && broad && modelFull) {
      return this.lockStrategy(path, 'full_regeneration', 'model fullContent on broad task')
    }

    if (locked) return locked

    const surgical = this.pickNextSurgicalMode(path)
    return this.lockStrategy(path, surgical, 'initial surgical attempt')
  }

  /** True when this edit_file must run full regeneration (not surgical find/replace). */
  requiresFullRegenerationExecution(path: string, objective: string | undefined): boolean {
    if (this.isFullRegenerationBlocked()) return false
    return (
      isFullRegenerationStrategy(this.getCurrentStrategy(path)) ||
      this.shouldOfferFullRewrite(path, objective)
    )
  }

  /** Escalate after validation/build failure; returns new locked strategy. */
  escalateAfterFailure(
    path: string,
    objective: string | undefined,
    details: PatchValidationDetail[]
  ): EditRetryMode {
    const failed = this.getCurrentStrategy(path)
    this.recordFailedStrategy(path, failed)

    if (this.isFullRegenerationBlocked()) {
      const next = this.pickNextSurgicalMode(path)
      return this.lockStrategy(path, next, 'targeted repair — surgical only')
    }

    if (
      isBroadRebuildForFile(path, objective) ||
      isJsxRelatedValidationFailure(details)
    ) {
      return this.lockStrategy(path, 'full_regeneration', 'jsx/broad rebuild failure')
    }

    const next = this.pickNextSurgicalMode(path)
    return this.lockStrategy(path, next, 'surgical retry')
  }

  getStrategySnapshot(path: string, objective: string | undefined): EditStrategySnapshot {
    const norm = path.replace(/\\/g, '/')
    const broad = isBroadRebuildForFile(path, objective)
    return {
      current: this.getCurrentStrategy(path),
      attempted: [...(this.attemptedModes.get(norm) ?? [])],
      retryCount: this.getRetryCount(path),
      jsxFailures: this.getJsxValidationCount(path),
      patchBuildFailures: this.getPatchBuildFailureTotal(path),
      allowFullRewrite: broad || isBroadUiRebuildIntent(objective),
      broadRebuild: broad,
      fullRewriteAttempted: this.hasAttemptedFullRewrite(path),
      escalationHistory: [...(this.escalationHistory.get(norm) ?? [])],
    }
  }

  recordFailedStrategy(path: string, mode: EditRetryMode): void {
    const norm = path.replace(/\\/g, '/')
    const list = this.attemptedModes.get(norm) ?? []
    if (!list.includes(mode)) list.push(mode)
    this.attemptedModes.set(norm, list)
  }

  getAttemptedStrategies(path: string): EditRetryMode[] {
    return [...(this.attemptedModes.get(path.replace(/\\/g, '/')) ?? [])]
  }

  recordValidationFailure(path: string, failedMode?: EditRetryMode): number {
    const norm = path.replace(/\\/g, '/')
    const mode =
      failedMode ?? this.getCurrentStrategy(path) ?? getEditRetryMode(this.getRetryCount(path))
    this.recordFailedStrategy(path, mode)
    const next = (this.retries.get(norm) ?? 0) + 1
    this.retries.set(norm, next)
    return next
  }

  getRetryCount(path: string): number {
    return this.retries.get(path.replace(/\\/g, '/')) ?? 0
  }

  hasExceededRetries(path: string): boolean {
    return this.getRetryCount(path) >= MAX_EDIT_VALIDATION_RETRIES
  }

  getSnapshot(path: string): string | undefined {
    return this.snapshots.get(path.replace(/\\/g, '/'))
  }

  /** Restore pre-edit file content after repeated validation failures. */
  async restoreSnapshot(projectId: string, path: string): Promise<boolean> {
    const content = this.getSnapshot(path)
    if (content == null) return false
    const res = await writeProjectFile(projectId, path, content)
    return res.ok
  }

  resetFile(path: string): void {
    const norm = path.replace(/\\/g, '/')
    this.retries.delete(norm)
    this.patchBuildFailuresTotal.delete(norm)
    this.patchBuildFailuresByKey.delete(norm)
    this.attemptedModes.delete(norm)
    this.currentStrategy.delete(norm)
    this.escalationHistory.delete(norm)
    this.regionFailures.delete(norm)
    this.lastFindLengths.delete(norm)
    this.jsxValidationFailures.delete(norm)
    this.errorSignatures.delete(norm)
    this.cssErrorSignatures.delete(norm)
    this.cssFindWithoutReplaceFailures.delete(norm)
    this.fullRewriteAttempted.delete(norm)
  }

  recordCssFindWithoutReplaceFailure(path: string): number {
    if (!isStylesheetPath(path)) return 0
    const norm = path.replace(/\\/g, '/')
    const next = (this.cssFindWithoutReplaceFailures.get(norm) ?? 0) + 1
    this.cssFindWithoutReplaceFailures.set(norm, next)
    return next
  }

  shouldForceCssFullContentAfterFindOnly(path: string): boolean {
    if (!isStylesheetPath(path)) return false
    return (this.cssFindWithoutReplaceFailures.get(path.replace(/\\/g, '/')) ?? 0) >= 3
  }

  recordCssValidationFailure(path: string, issues: CssValidationIssue[]): number {
    if (!isStylesheetPath(path)) return 0
    const norm = path.replace(/\\/g, '/')
    const sig = cssErrorSignature(issues)
    const bySig = this.cssErrorSignatures.get(norm) ?? new Map<string, number>()
    const next = (bySig.get(sig) ?? 0) + 1
    bySig.set(sig, next)
    this.cssErrorSignatures.set(norm, bySig)
    return next
  }

  hasRepeatedCssErrorSignature(path: string, issues: CssValidationIssue[]): boolean {
    const norm = path.replace(/\\/g, '/')
    const sig = cssErrorSignature(issues)
    return (this.cssErrorSignatures.get(norm)?.get(sig) ?? 0) >= 2
  }

  /** Same invalid CSS twice on calculator/demo apps → full stylesheet regeneration. */
  shouldTriggerCssFullRegeneration(path: string, objective: string | undefined): boolean {
    if (this.targetedErrorRepair) return false
    if (!isStylesheetPath(path)) return false
    if (!isBroadUiRebuildIntent(objective) && !isCalculatorTemplateIntent(objective)) {
      return false
    }
    if (this.hasAttemptedFullRewrite(path)) return false
    const norm = path.replace(/\\/g, '/')
    const bySig = this.cssErrorSignatures.get(norm)
    if (!bySig) return false
    return [...bySig.values()].some((n) => n >= 2)
  }

  /** Track patch-build failures per (file + find/replace key). */
  recordTargetedFindMiss(path: string, signature: string): number {
    const norm = path.replace(/\\/g, '/')
    const bySig = this.targetedFindMisses.get(norm) ?? new Map<string, number>()
    bySig.set(signature, (bySig.get(signature) ?? 0) + 1)
    this.targetedFindMisses.set(norm, bySig)
    return bySig.get(signature) ?? 0
  }

  getTargetedFindMissCount(path: string, signature: string): number {
    return this.targetedFindMisses.get(path.replace(/\\/g, '/'))?.get(signature) ?? 0
  }

  recordPatchBuildFailure(path: string, failureKey: string): number {
    const norm = path.replace(/\\/g, '/')
    this.patchBuildFailuresTotal.set(norm, (this.patchBuildFailuresTotal.get(norm) ?? 0) + 1)

    const byKey = this.patchBuildFailuresByKey.get(norm) ?? new Map<string, number>()
    byKey.set(failureKey, (byKey.get(failureKey) ?? 0) + 1)
    this.patchBuildFailuresByKey.set(norm, byKey)

    return byKey.get(failureKey) ?? 0
  }

  getPatchBuildFailureTotal(path: string): number {
    return this.patchBuildFailuresTotal.get(path.replace(/\\/g, '/')) ?? 0
  }

  getPatchBuildFailureCount(path: string, failureKey: string): number {
    const byKey = this.patchBuildFailuresByKey.get(path.replace(/\\/g, '/'))
    return byKey?.get(failureKey) ?? 0
  }

  recordJsxValidationFailure(path: string, details: PatchValidationDetail[]): number {
    if (!isReactFile(path) || !isJsxRelatedValidationFailure(details)) {
      return this.getJsxValidationCount(path)
    }
    const norm = path.replace(/\\/g, '/')
    const next = (this.jsxValidationFailures.get(norm) ?? 0) + 1
    this.jsxValidationFailures.set(norm, next)

    const sig = validationErrorSignature(details)
    const bySig = this.errorSignatures.get(norm) ?? new Map<string, number>()
    bySig.set(sig, (bySig.get(sig) ?? 0) + 1)
    this.errorSignatures.set(norm, bySig)
    return next
  }

  getJsxValidationCount(path: string): number {
    return this.jsxValidationFailures.get(path.replace(/\\/g, '/')) ?? 0
  }

  hasRepeatedErrorSignature(path: string, details: PatchValidationDetail[]): boolean {
    const norm = path.replace(/\\/g, '/')
    const sig = validationErrorSignature(details)
    return (this.errorSignatures.get(norm)?.get(sig) ?? 0) >= 2
  }

  hasAttemptedFullRewrite(path: string): boolean {
    return this.fullRewriteAttempted.has(path.replace(/\\/g, '/'))
  }

  markFullRewriteAttempted(path: string): void {
    this.fullRewriteAttempted.add(path.replace(/\\/g, '/'))
  }

  /** After repeated JSX failures on a broad UI task, allow full-file regeneration. */
  shouldOfferFullRewrite(path: string, objective: string | undefined): boolean {
    if (this.targetedErrorRepair) return false
    if (!isBroadUiRebuildIntent(objective)) return false
    const isCssTarget = resolveRegenerationTarget(path) === 'css'
    if (!isReactFile(path) && !isCssTarget) return false
    if (isCssTarget && isBroadRebuildForFile(path, objective)) {
      if (this.hasAttemptedFullRewrite(path)) return false
      if (this.shouldTriggerCssFullRegeneration(path, objective)) return true
      return (
        this.getRetryCount(path) >= 1 ||
        this.getPatchBuildFailureTotal(path) >= 1
      )
    }
    if (!isReactFile(path)) return false
    if (this.hasAttemptedFullRewrite(path)) {
      return (
        isCalculatorTemplateIntent(objective) &&
        !this.fullRewriteAttempted.has(`${path.replace(/\\/g, '/')}:template`)
      )
    }
    if (isBroadRebuildForFile(path, objective)) {
      return (
        this.getJsxValidationCount(path) >= 1 ||
        this.getRetryCount(path) >= 1 ||
        this.getPatchBuildFailureTotal(path) >= 1
      )
    }
    return this.getJsxValidationCount(path) >= JSX_VALIDATION_ESCAPE_THRESHOLD
  }

  markDeterministicTemplateAttempted(path: string): void {
    this.fullRewriteAttempted.add(`${path.replace(/\\/g, '/')}:template`)
    this.lockStrategy(path, 'deterministic_template', 'built-in template')
  }

  /** Stop feeding surgical retry prompts — escape or escalate only. */
  shouldBlockSurgicalRetry(path: string, objective: string | undefined): boolean {
    if (this.isFullRegenerationBlocked()) return false
    if (this.shouldOfferFullRewrite(path, objective)) return true
    const norm = path.replace(/\\/g, '/')
    const bySig = this.errorSignatures.get(norm)
    if (!bySig) return false
    return [...bySig.values()].some((n) => n >= 2)
  }

  /** Stable key for the edit region (find block or line range). */
  regionKeyForArgs(args: Record<string, unknown>): string {
    const find = typeof args.find === 'string' ? args.find.trim().slice(0, 80) : ''
    if (find) return `find:${find}`
    if (typeof args.lineStart === 'number' && typeof args.lineEnd === 'number') {
      return `lines:${args.lineStart}-${args.lineEnd}`
    }
    if (typeof args.fullContent === 'string' && args.fullContent.trim()) {
      return 'full:rewrite'
    }
    return 'unknown'
  }

  recordRegionFailure(path: string, args: Record<string, unknown>): number {
    const norm = path.replace(/\\/g, '/')
    const key = this.regionKeyForArgs(args)
    const byRegion = this.regionFailures.get(norm) ?? new Map<string, number>()
    const next = (byRegion.get(key) ?? 0) + 1
    byRegion.set(key, next)
    this.regionFailures.set(norm, byRegion)
    return next
  }

  getRegionFailureCount(path: string, args: Record<string, unknown>): number {
    const norm = path.replace(/\\/g, '/')
    const key = this.regionKeyForArgs(args)
    return this.regionFailures.get(norm)?.get(key) ?? 0
  }

  /** After 2 failures on the same region, edits must shrink — no wider scope. */
  mustNarrowScope(path: string, args: Record<string, unknown>): boolean {
    return this.getRegionFailureCount(path, args) >= 2
  }

  recordFindLength(path: string, findLength: number): void {
    const norm = path.replace(/\\/g, '/')
    const prev = this.lastFindLengths.get(norm) ?? 0
    if (findLength > prev) this.lastFindLengths.set(norm, findLength)
  }

  getLastFindLength(path: string): number {
    return this.lastFindLengths.get(path.replace(/\\/g, '/')) ?? 0
  }
}

export function formatValidationIssueLines(details: PatchValidationDetail[]): string[] {
  return details.map((d) => {
    const loc = d.line != null ? ` near line ${d.line}` : ''
    const parser =
      d.officialParse === 'ok'
        ? '\n  Official TSX parser succeeded'
        : d.code === 'tsx_parse_error'
          ? '\n  Official TSX parser failed'
          : ''
    const hint = d.hint ? `\n  Hint: ${d.hint}` : ''
    const comparison = d.comparisonNote
      ? `\n  Validator comparison:\n${d.comparisonNote
          .split('\n')
          .map((l) => `    ${l}`)
          .join('\n')}`
      : ''
    return `- ${d.message}${loc}${parser}${hint}${comparison}`
  })
}

/** Structured message injected into the tool loop for model retry. */
export function buildEditValidationRecoveryMessage(opts: {
  path: string
  details: PatchValidationDetail[]
  retryCount: number
  maxRetries: number
  escalated: boolean
  surroundingSnippet?: string
  beforeContent?: string
  objective?: string
  suggestFullRewrite?: boolean
  fileEditPolicy?: FileEditPolicyResolution
  isTargetedRepair?: boolean
  find?: string
  replace?: string
  tscAfterPatch?: string[]
  patchBuildFailure?: import('@/lib/agent/surgical-patch-build').PatchBuildFailureDetails
  targetedFindMissCount?: number
}): string {
  const {
    path,
    details,
    retryCount,
    maxRetries,
    escalated,
    surroundingSnippet,
    beforeContent = '',
    suggestFullRewrite,
    isTargetedRepair,
  } = opts

  if (isTargetedRepair && opts.fileEditPolicy?.selectedPolicy === 'surgicalRequired') {
    return buildTargetedTsValidationFailureMessage({
      path,
      details,
      beforeContent,
      objective: opts.objective,
      find: opts.find,
      replace: opts.replace,
      tscAfterPatch: opts.tscAfterPatch,
      patchBuildFailure: opts.patchBuildFailure,
      targetedFindMissCount: opts.targetedFindMissCount,
    })
  }

  const header = escalated
    ? `EDIT VALIDATION FAILED — escalated to user (${retryCount}/${maxRetries} retries on ${path})`
    : suggestFullRewrite
      ? `EDIT VALIDATION FAILED — switching to full component regeneration on ${path}`
      : `EDIT VALIDATION FAILED — retry ${retryCount}/${maxRetries} on ${path}`

  const body = buildJsxRecoveryInstructions({
    path,
    before: beforeContent,
    retryCount,
    maxRetries,
    details,
    escalated,
    suggestFullRewrite,
    fileEditPolicy: opts.fileEditPolicy,
  })

  const parts = [header, '', body]

  if (surroundingSnippet) {
    parts.push('', 'Surrounding JSX/context:', surroundingSnippet)
  }

  if (!escalated) {
    parts.push('', 'The edit was NOT applied. read_file then edit_file with the strategy above.')
  }

  return parts.join('\n')
}

/** Extract a small window around a line for JSX repair context. */
export function snippetAroundLine(
  content: string,
  line: number,
  radius = 6
): string {
  const lines = content.split('\n')
  const idx = Math.max(0, Math.min(lines.length - 1, line - 1))
  const start = Math.max(0, idx - radius)
  const end = Math.min(lines.length, idx + radius + 1)
  return lines
    .slice(start, end)
    .map((text, i) => `${start + i + 1}| ${text}`)
    .join('\n')
}
