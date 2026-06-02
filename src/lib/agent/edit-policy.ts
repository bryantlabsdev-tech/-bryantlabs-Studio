import type { PatchValidationOptions } from '@/lib/agent/patch-validate'
import { isEnhancementIntent } from '@/lib/agent/enhancement-intent'
import {
  isBroadRebuildForFile,
  isBroadRebuildTargetFile,
  isBroadUiRebuildIntent,
} from '@/lib/agent/jsx-task-intent'
import {
  effectiveRoutingObjective,
  isEffectiveGreenfieldCreate,
} from '@/lib/agent/run-routing-context'

export { isBroadRebuildForFile }

export type EditPolicyKind = 'surgical' | 'broad_rebuild' | 'error_fix' | 'iterative_enhancement'

export interface EditPolicy {
  kind: EditPolicyKind
  /** Human-readable label for prompts and stream. */
  label: string
  requireReadBeforeEdit: boolean
  /** Max lines in a single find string (0 = use default caps in safe mode). */
  maxFindLines: number
  allowLargeDiff: boolean
  allowMultiJsxRootChange: boolean
  /** Prefer escalating to full regeneration sooner on JSX failures. */
  preferFullRegenerationEarly: boolean
  allowFullRewriteOnPath: (path: string) => boolean
  allowBroadReactSafeMode: (path: string) => boolean
}

const SURGICAL_POLICY: EditPolicy = {
  kind: 'surgical',
  label: 'Surgical edits',
  requireReadBeforeEdit: true,
  maxFindLines: 15,
  allowLargeDiff: false,
  allowMultiJsxRootChange: false,
  preferFullRegenerationEarly: false,
  allowFullRewriteOnPath: () => false,
  allowBroadReactSafeMode: () => false,
}

function broadRebuildPolicy(objective: string): EditPolicy {
  return {
    kind: 'broad_rebuild',
    label: 'Broad UI rebuild',
    requireReadBeforeEdit: true,
    maxFindLines: 0,
    allowLargeDiff: true,
    allowMultiJsxRootChange: true,
    preferFullRegenerationEarly: true,
    allowFullRewriteOnPath: (path) => isBroadRebuildForFile(path, objective),
    allowBroadReactSafeMode: (path) => isBroadRebuildForFile(path, objective),
  }
}

const ERROR_FIX_POLICY: EditPolicy = {
  kind: 'error_fix',
  label: 'Targeted error fix',
  requireReadBeforeEdit: true,
  maxFindLines: 12,
  allowLargeDiff: false,
  allowMultiJsxRootChange: false,
  preferFullRegenerationEarly: false,
  allowFullRewriteOnPath: () => false,
  allowBroadReactSafeMode: () => false,
}

const ITERATIVE_ENHANCEMENT_POLICY: EditPolicy = {
  kind: 'iterative_enhancement',
  label: 'Iterative enhancement',
  requireReadBeforeEdit: true,
  maxFindLines: 12,
  allowLargeDiff: false,
  allowMultiJsxRootChange: false,
  preferFullRegenerationEarly: false,
  allowFullRewriteOnPath: () => false,
  allowBroadReactSafeMode: () => false,
}

export function resolveEditPolicy(opts: {
  objective: string
  isErrorFix?: boolean
  errorFixTargetFile?: string | null
  runStartedAsGreenfield?: boolean
}): EditPolicy {
  if (opts.isErrorFix || opts.errorFixTargetFile) {
    return ERROR_FIX_POLICY
  }
  const routingObjective = effectiveRoutingObjective(opts.objective)
  const greenfieldCreate = isEffectiveGreenfieldCreate(opts.objective)
  if (greenfieldCreate) {
    return broadRebuildPolicy(routingObjective)
  }
  if (isEnhancementIntent(routingObjective, {
    runStartedAsGreenfield: greenfieldCreate,
  })) {
    return ITERATIVE_ENHANCEMENT_POLICY
  }
  if (isBroadUiRebuildIntent(routingObjective)) {
    return broadRebuildPolicy(routingObjective)
  }
  return SURGICAL_POLICY
}

export function validationOptsFromPolicy(
  path: string,
  policy: EditPolicy,
  objective: string,
  extra?: Partial<PatchValidationOptions>
): PatchValidationOptions {
  const beforeContent = extra?.beforeContent
  if (policy.kind === 'error_fix') {
    return {
      beforeContent,
      allowFullRewrite: false,
      allowLargeDiff: policy.allowLargeDiff,
      allowMultiJsxRootChange: policy.allowMultiJsxRootChange,
      ...extra,
    }
  }
  if (policy.allowFullRewriteOnPath(path) || isBroadRebuildForFile(path, objective)) {
    return {
      beforeContent,
      allowFullRewrite: true,
      allowLargeDiff: policy.allowLargeDiff,
      allowMultiJsxRootChange: policy.allowMultiJsxRootChange,
      ...extra,
    }
  }
  return { beforeContent, ...extra }
}

export function buildEditPolicyPromptBlock(policy: EditPolicy): string {
  switch (policy.kind) {
    case 'broad_rebuild':
      return `
EDIT POLICY — BROAD UI REBUILD (overrides default surgical-only rules):
- User wants a material UI change (dashboard, form, full component, etc.)
- On App.tsx / App.jsx / index.css / app.css: you MAY use fullContent or replace the whole component when needed
- Still read_file first, then prefer one coherent rewrite over dozens of tiny failed patches
- For ${isBroadRebuildTargetFile('src/App.tsx') ? 'src/App.tsx' : 'target files'}: full replacement is allowed
- Use read_diagnostics after large edits if build errors appear
`
    case 'iterative_enhancement':
      return `
EDIT POLICY — ITERATIVE ENHANCEMENT (mandatory):
- User asked to enhance/improve the EXISTING app — do NOT rebuild from scratch
- read_file src/App.tsx and src/index.css before any edit
- Use edit_file find+replace only — preserve working logic and calc-shell, calc-display, calc-grid, calc-btn
- Do NOT use fullContent on App.tsx when the file already builds
- CSS-only styling changes may use find+replace or fullContent on index.css only when needed
- Run read_diagnostics after edits if build errors appear
`
    case 'error_fix':
      return `
EDIT POLICY — TARGETED BUILD-ERROR FIX (mandatory):
- A build/typecheck already failed — do NOT regenerate or fullContent-replace any existing file
- read_file the exact file from the error, then edit_file with find+replace on ONLY the cited line(s)
- Never use fullContent or allowFullRewrite unless the user explicitly asked for a full rewrite in this message
- One minimal patch per error; no refactors, no UI rewrites
- Common fixes: add types for implicit any; use useState<T | null>(null); never compare numbers to ""
`
    default:
      return `
EDIT POLICY — SURGICAL (default):
- read_file before every edit_file on existing files
- find+replace with verbatim text from read_file; max ~${policy.maxFindLines} lines per find
- No fullContent on .tsx/.jsx except brand-new files
`
  }
}

/** Prompt fragment replacing strict JSX rules when broad rebuild is active. */
export function buildJsxRulesForPolicy(policy: EditPolicy): string {
  if (policy.kind === 'broad_rebuild') {
    return `
REACT / JSX — BROAD REBUILD MODE:
- read_file first, then you may rewrite App.tsx (or app.css) as a cohesive unit
- fullContent is allowed on src/App.tsx, src/App.jsx, src/index.css, src/app.css when replacing the starter UI
- Prefer one or two large edits over many failing micro-patches
- Preserve valid TSX syntax, imports, and export default
`
  }
  return ''
}
