import { isBroadUiRebuildIntent } from '@/lib/agent/jsx-task-intent'
import { isHallucinatedNumberedComponentPath } from '@/lib/agent/plan-file-validator'
import { isInferredComponentPath } from '@/lib/agent/plan-grounding'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { isPathEditable } from '@/lib/agent/safety'

export type NewFileConfidence = 'high' | 'medium' | 'low'

export type ProposedPathKind = 'existing' | 'new_file' | 'reject'

export interface ProposedPathClassification {
  kind: ProposedPathKind
  path: string
  confidence: NewFileConfidence
  reason: string
  /** Suggested newFile flag for planner output */
  suggestNewFile: boolean
}

const VALID_NEW_FILE_EXT =
  /\.(tsx|jsx|ts|js|css|scss|module\.css|module\.scss)$/i

const BACKEND_OR_SERVER_SEGMENTS =
  /(^|\/)(api|server|backend|services?|controllers?|routes?|models?|middleware|database|db|prisma|migrations?|workers?|jobs?|cron)(\/|$)/i

const UI_REFACTOR_TASK_RE =
  /\b(componentiz|componentis|refactor|decompos|split\s+into|extract\s+(?:a\s+)?component|ui\s+rebuild|rebuild\s+(?:the\s+)?ui|new\s+component|separate\s+components?|multiple\s+components?)/i

export function isUiRefactorOrComponentizationTask(task: string | undefined): boolean {
  const t = (task ?? '').trim()
  if (!t) return false
  return isBroadUiRebuildIntent(t) || UI_REFACTOR_TASK_RE.test(t)
}

export function isValidNewFileExtension(path: string): boolean {
  return VALID_NEW_FILE_EXT.test(path)
}

export function isHallucinatedOutsideRepoPath(path: string): boolean {
  const norm = normalizeRepoPath(path)
  if (!norm || norm.includes('..')) return true
  if (!norm.startsWith('src/')) return true
  if (BACKEND_OR_SERVER_SEGMENTS.test(norm)) return true
  return false
}

/** Parent dir exists, or path is a new subfolder under src/ with indexed src files. */
export function repoParentDirectoryExists(
  parentDir: string,
  catalog: IndexedPathCatalog
): boolean {
  const parent = normalizeRepoPath(parentDir)
  if (!parent) return catalog.entries.some((e) => e.path.startsWith('src/'))

  if (catalog.pathSet.has(parent)) return true
  if (catalog.entries.some((e) => e.path === parent || e.path.startsWith(`${parent}/`))) {
    return true
  }

  if (parent.startsWith('src/') || parent === 'src') {
    const depth = parent === 'src' ? 0 : parent.split('/').length - 1
    if (depth <= 2 && catalog.entries.some((e) => e.path.startsWith('src/'))) {
      return true
    }
  }

  return false
}

export function scoreNewFileConfidence(
  path: string,
  task: string | undefined,
  explicitNewFile: boolean
): NewFileConfidence {
  const norm = normalizeRepoPath(path)
  if (explicitNewFile) return 'high'

  const uiTask = isUiRefactorOrComponentizationTask(task)
  const pascalComponent = isInferredComponentPath(norm)
  const isCss =
    /\.(css|scss|module\.css|module\.scss)$/i.test(norm) &&
    (norm.includes('/components/') ||
      norm.includes('/styles/') ||
      /\/(index|app|styles|global)\.(css|scss)$/i.test(norm) ||
      norm === 'src/styles.css')

  if (pascalComponent && norm.includes('/components/') && uiTask) return 'high'
  if (pascalComponent && uiTask && !/^src\/[A-Z][A-Za-z0-9]*\.(tsx|jsx)$/.test(norm)) {
    return 'medium'
  }
  if (/^src\/[A-Z][A-Za-z0-9]*\.(tsx|jsx)$/.test(norm) && !uiTask) {
    return 'low'
  }
  if (isCss && uiTask) return 'medium'
  if (/src\/(utils|hooks|lib)\/[A-Za-z0-9]+\.(ts|tsx)$/.test(norm) && uiTask) {
    return 'medium'
  }
  if (pascalComponent || isCss) return 'low'
  return 'low'
}

export function classifyProposedPlanPath(
  path: string,
  catalog: IndexedPathCatalog,
  task?: string,
  opts?: { explicitNewFile?: boolean }
): ProposedPathClassification {
  const norm = normalizeRepoPath(path)
  const explicit = opts?.explicitNewFile === true

  if (!norm) {
    return {
      kind: 'reject',
      path: path,
      confidence: 'low',
      reason: 'Empty path',
      suggestNewFile: false,
    }
  }

  if (
    isHallucinatedNumberedComponentPath(norm) &&
    !(task ?? '').toLowerCase().includes(norm.split('/').pop()?.toLowerCase() ?? '')
  ) {
    return {
      kind: 'reject',
      path: norm,
      confidence: 'low',
      reason:
        'Numbered component path (Button0.tsx, etc.) not in project — edit existing App.tsx instead',
      suggestNewFile: false,
    }
  }

  if (catalog.pathSet.has(norm)) {
    return {
      kind: 'existing',
      path: norm,
      confidence: 'high',
      reason: 'Path exists in repo index',
      suggestNewFile: false,
    }
  }

  if (!isPathEditable(norm)) {
    return {
      kind: 'reject',
      path: norm,
      confidence: 'low',
      reason: 'Path not editable',
      suggestNewFile: false,
    }
  }

  if (isHallucinatedOutsideRepoPath(norm)) {
    return {
      kind: 'reject',
      path: norm,
      confidence: 'low',
      reason: 'Outside src/ or backend/service path not allowed for UI plans',
      suggestNewFile: false,
    }
  }

  if (!isValidNewFileExtension(norm)) {
    return {
      kind: 'reject',
      path: norm,
      confidence: 'low',
      reason: 'Invalid extension for new frontend file',
      suggestNewFile: false,
    }
  }

  const parts = norm.split('/')
  const parent = parts.length > 1 ? parts.slice(0, -1).join('/') : ''
  if (!repoParentDirectoryExists(parent, catalog)) {
    return {
      kind: 'reject',
      path: norm,
      confidence: 'low',
      reason: `Parent directory "${parent || '(root)'}" not found in repo`,
      suggestNewFile: false,
    }
  }

  const confidence = scoreNewFileConfidence(norm, task, explicit)
  const uiTask = isUiRefactorOrComponentizationTask(task)

  if (explicit) {
    return {
      kind: 'new_file',
      path: norm,
      confidence: 'high',
      reason: 'Explicit newFile plan entry',
      suggestNewFile: true,
    }
  }

  if (confidence === 'low' && !uiTask) {
    return {
      kind: 'reject',
      path: norm,
      confidence: 'low',
      reason: 'Not in repo index — set newFile: true or use an indexed path',
      suggestNewFile: true,
    }
  }

  if (confidence === 'low') {
    return {
      kind: 'new_file',
      path: norm,
      confidence: 'medium',
      reason: 'Inferred new file during UI refactor (low confidence)',
      suggestNewFile: true,
    }
  }

  return {
    kind: 'new_file',
    path: norm,
    confidence,
    reason:
      confidence === 'high'
        ? 'New UI component or style file for refactor'
        : 'Inferred new file during UI refactor',
    suggestNewFile: true,
  }
}
