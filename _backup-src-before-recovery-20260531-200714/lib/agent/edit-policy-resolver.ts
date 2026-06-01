import { isReactFile } from '@/lib/agent/jsx-edit-strategy'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { isPathInRunCreated } from '@/lib/agent/run-created-files'
import { isRunCreatedReactComponent } from '@/lib/agent/run-created-component-edit'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import { shouldUseBroadUiFullContentPolicy } from '@/lib/agent/broad-ui-app-policy'
import {
  isEnhancementIntent,
  isGreenfieldCalculatorIntent,
} from '@/lib/agent/enhancement-intent'
import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'

export type SelectedEditPolicy =
  | 'fullContentOnly'
  | 'surgicalRequired'
  | 'fullContentAllowed'
  | 'generic'

export interface FileEditPolicyResolution {
  path: string
  runCreatedFile: boolean
  selectedPolicy: SelectedEditPolicy
  reason: string
  /** Form B only — reject find/replace. */
  requireFullContentOnly: boolean
  /** Allow fullContent on .tsx/.jsx without allowFullRewrite flag. */
  allowFullContentOnReact: boolean
  /** Skip React safe-mode surgical blocks (narrow find, block fullContent, etc.). */
  disableSurgicalRestrictions: boolean
  /** Broad UI rebuild / demo app generation task. */
  broadUiRebuild?: boolean
  /** Implied allowFullRewrite for diagnostics. */
  allowFullRewrite?: boolean
}

export interface ResolveFileEditPolicyOptions {
  path: string
  runCreatedFiles?: Set<string>
  runCreatedFilePaths?: Iterable<string>
  isTargetedRepair?: boolean
  objective?: string
  beforeContent?: string
  /** Primary TS code from build diagnostics (e.g. TS2872). */
  tsDiagnosticCode?: string
}

function targetedRepairReason(objective?: string, tsCode?: string): string {
  const code =
    tsCode?.toUpperCase() ??
    (objective?.match(/\bTS\d{4}\b/i)?.[0]?.toUpperCase())
  if (code === 'TS2872' || /always truthy/i.test(objective ?? '')) {
    return 'TypeScript diagnostic targeted fix (TS2872 always-truthy expression)'
  }
  if (code) {
    return `TypeScript diagnostic targeted fix (${code})`
  }
  return 'Targeted build/error repair — surgical line edits only'
}

function isTsxComponent(path: string): boolean {
  return /\.(tsx|jsx)$/i.test(normalizeRepoPath(path))
}

function broadUiFullContentResolution(
  path: string,
  runCreatedFile: boolean,
  reasonSuffix: string
): FileEditPolicyResolution {
  return {
    path,
    runCreatedFile,
    selectedPolicy: 'fullContentAllowed',
    reason: `Broad UI rebuild — full file replacement allowed (${reasonSuffix})`,
    requireFullContentOnly: false,
    allowFullContentOnReact: true,
    disableSurgicalRestrictions: true,
    broadUiRebuild: true,
    allowFullRewrite: true,
  }
}

/**
 * Run-created React components use fullContentOnly unless targeted repair overrides.
 * Returns a violation message when runCreatedFile + .tsx/.jsx but policy is not fullContentOnly.
 */
export function getRunCreatedReactPolicyViolation(
  resolution: FileEditPolicyResolution,
  opts?: { isTargetedRepair?: boolean; isEnhancementIntent?: boolean }
): string | null {
  if (opts?.isTargetedRepair || opts?.isEnhancementIntent) return null
  if (
    resolution.broadUiRebuild === true &&
    (resolution.selectedPolicy === 'fullContentOnly' ||
      resolution.allowFullContentOnReact === true)
  ) {
    return null
  }
  const norm = normalizeRepoPath(resolution.path)
  if (!resolution.runCreatedFile || !norm) return null
  if (!/\.(tsx|jsx)$/i.test(norm)) return null
  if (resolution.selectedPolicy === 'fullContentOnly') return null
  return (
    `INTERNAL POLICY VIOLATION: runCreatedFile=true path=${norm} ` +
    `selectedPolicy=${resolution.selectedPolicy} expected fullContentOnly`
  )
}

export type EditPolicyDiagnosticPhase = 'resolver' | 'validator' | 'execute'

export function formatEditPolicyDiagnosticLine(
  phase: EditPolicyDiagnosticPhase,
  resolution: FileEditPolicyResolution,
  extra?: string
): string {
  const base =
    `[edit-policy:${phase}] path=${resolution.path} ` +
    `runCreatedFile=${resolution.runCreatedFile} ` +
    `broadUiRebuild=${resolution.broadUiRebuild === true} ` +
    `selectedPolicy=${resolution.selectedPolicy} ` +
    `allowFullRewrite=${resolution.allowFullRewrite === true} ` +
    `reason=${resolution.reason}`
  return extra ? `${base} ${extra}` : base
}

export function emitEditPolicyDiagnostics(
  phase: EditPolicyDiagnosticPhase,
  resolution: FileEditPolicyResolution,
  sink?: (message: string) => void,
  extra?: string,
  policyOpts?: Pick<ResolveFileEditPolicyOptions, 'isTargetedRepair' | 'objective'>
): void {
  const line = formatEditPolicyDiagnosticLine(phase, resolution, extra)
  if (sink) sink(line)
  else if (import.meta.env.DEV) console.debug(line)

  const violation = getRunCreatedReactPolicyViolation(resolution, {
    isTargetedRepair: policyOpts?.isTargetedRepair,
    isEnhancementIntent: policyOpts?.objective
      ? isEnhancementIntent(policyOpts.objective)
      : undefined,
  })
  if (violation) {
    if (sink) sink(violation)
    else console.error(violation)
  }
}

export function resolveFileEditPolicy(
  opts: ResolveFileEditPolicyOptions
): FileEditPolicyResolution {
  const path = normalizeRepoPath(opts.path) || opts.path
  const runCreatedFile = isPathInRunCreated(
    path,
    opts.runCreatedFiles,
    opts.runCreatedFilePaths
  )

  // Priority 1 — targeted build/error repair (overrides run-created + broad UI)
  if (opts.isTargetedRepair) {
    return {
      path,
      runCreatedFile,
      selectedPolicy: isReactFile(path) ? 'surgicalRequired' : 'generic',
      reason: targetedRepairReason(opts.objective, opts.tsDiagnosticCode),
      requireFullContentOnly: false,
      allowFullContentOnReact: false,
      disableSurgicalRestrictions: false,
      broadUiRebuild: false,
      allowFullRewrite: false,
    }
  }

  // Priority 1b — iterative enhancement (explicit only; greenfield create-from-scratch wins)
  if (isEnhancementIntent(opts.objective) && !isGreenfieldCalculatorIntent(opts.objective)) {
    if (isStylesheetPath(path)) {
      return {
        path,
        runCreatedFile,
        selectedPolicy: 'fullContentAllowed',
        reason: 'Iterative enhancement — index.css may use find+replace or full stylesheet when styling only',
        requireFullContentOnly: false,
        allowFullContentOnReact: false,
        disableSurgicalRestrictions: false,
        broadUiRebuild: false,
        allowFullRewrite: false,
      }
    }
    if (isReactFile(path) && isTsxComponent(path)) {
      return {
        path,
        runCreatedFile,
        selectedPolicy: 'surgicalRequired',
        reason: 'Iterative enhancement — surgical find+replace on App.tsx only (preserve working code)',
        requireFullContentOnly: false,
        allowFullContentOnReact: false,
        disableSurgicalRestrictions: false,
        broadUiRebuild: false,
        allowFullRewrite: false,
      }
    }
  }

  // Priority 2 — run-created React component
  if (isRunCreatedReactComponent(path, runCreatedFile)) {
    const broadRunCreated =
      isBroadUiRebuildIntent(opts.objective) && !isEnhancementIntent(opts.objective)
    return {
      path,
      runCreatedFile: true,
      selectedPolicy: 'fullContentOnly',
      reason: broadRunCreated
        ? 'Run-created App — broad UI rebuild allows fullContent for entire file'
        : 'Run-created .tsx/.jsx component in this run — fullContent required for entire file',
      requireFullContentOnly: true,
      allowFullContentOnReact: true,
      disableSurgicalRestrictions: true,
      allowFullRewrite: true,
      broadUiRebuild: broadRunCreated,
    }
  }

  // Priority 3 — stylesheets (run-created or not)
  if (isStylesheetPath(path)) {
    const broadCss = shouldUseBroadUiFullContentPolicy({
      path,
      objective: opts.objective,
      beforeContent: opts.beforeContent,
      isTargetedRepair: opts.isTargetedRepair,
    })
    if (broadCss) {
      return broadUiFullContentResolution(path, runCreatedFile, 'stylesheet')
    }
    return {
      path,
      runCreatedFile,
      selectedPolicy: 'fullContentAllowed',
      reason: runCreatedFile
        ? 'Run-created stylesheet — use find+replace or fullContent (valid CSS)'
        : 'Stylesheet — find+replace or full stylesheet replacement',
      requireFullContentOnly: false,
      allowFullContentOnReact: true,
      disableSurgicalRestrictions: false,
    }
  }

  // Priority 4 — broad UI rebuild on App.tsx / index.css (simple or placeholder app)
  if (
    shouldUseBroadUiFullContentPolicy({
      path,
      objective: opts.objective,
      beforeContent: opts.beforeContent,
      isTargetedRepair: false,
    })
  ) {
    const suffix = isStylesheetPath(path)
      ? 'stylesheet'
      : 'main App entry — placeholder/simple app'
    return broadUiFullContentResolution(path, runCreatedFile, suffix)
  }

  // Priority 5 — existing React component (surgical)
  if (isReactFile(path) && isTsxComponent(path)) {
    return {
      path,
      runCreatedFile: false,
      selectedPolicy: 'surgicalRequired',
      reason: 'Existing React component — surgical find+replace required',
      requireFullContentOnly: false,
      allowFullContentOnReact: false,
      disableSurgicalRestrictions: false,
      broadUiRebuild: false,
      allowFullRewrite: false,
    }
  }

  if (isTsxComponent(path)) {
    return {
      path,
      runCreatedFile,
      selectedPolicy: 'fullContentAllowed',
      reason: 'Generic TSX file — fullContent allowed with allowFullRewrite',
      requireFullContentOnly: false,
      allowFullContentOnReact: false,
      disableSurgicalRestrictions: false,
    }
  }

  return {
    path,
    runCreatedFile,
    selectedPolicy: 'generic',
    reason: 'Non-React file — standard edit forms',
    requireFullContentOnly: false,
    allowFullContentOnReact: true,
    disableSurgicalRestrictions: false,
  }
}

/** Keep run-created status for the entire agent run (never un-mark). */
export function persistRunCreatedForRun(
  path: string,
  runCreatedFiles?: Set<string>
): void {
  const norm = normalizeRepoPath(path)
  if (norm && runCreatedFiles) {
    runCreatedFiles.add(norm)
  }
}

export function logFileEditPolicyDiagnostics(resolution: FileEditPolicyResolution): void {
  emitEditPolicyDiagnostics('resolver', resolution)
}

/** Belt-and-suspenders: re-resolve if invariant violated (should not happen after priority fix). */
export function enforceAuthoritativeFileEditPolicy(
  resolution: FileEditPolicyResolution,
  opts: ResolveFileEditPolicyOptions
): FileEditPolicyResolution {
  if (opts.isTargetedRepair) return resolution
  if (!getRunCreatedReactPolicyViolation(resolution, opts)) return resolution
  return resolveFileEditPolicy({ ...opts, isTargetedRepair: false })
}
