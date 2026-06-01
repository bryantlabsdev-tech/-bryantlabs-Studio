import type { AgentPlan, AgentPlanFile, PlanFileClassification } from '@/types/agent'
import { validateProposedNewFilePath } from '@/lib/agent/paths'
import type { IndexedPathCatalog } from '@/lib/agent/paths'
/** Numbered component paths the model often hallucinates (Button0.tsx, etc.). */
export function isHallucinatedNumberedComponentPath(path: string): boolean {
  const base = path.split('/').pop() ?? path
  return /^(Button|Component|Widget|Cell|Item|Btn)\d+\.(tsx|jsx|ts|js)$/i.test(base)
}
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { filterEditablePaths } from '@/lib/agent/safety'

export interface PlanFileValidationResult {
  valid: boolean
  /** Missing paths need explicit create_new_files / replan — not hard-blocked yet. */
  needsReplan: boolean
  blocked: { path: string; reason: string }[]
  unclassified: { path: string; reason: string }[]
  readExisting: string[]
  editExisting: string[]
  createNew: string[]
  scheduledCreations: Set<string>
}

function normPaths(paths: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of paths) {
    const n = normalizeRepoPath(p)
    if (!n || seen.has(n)) continue
    seen.add(n)
    out.push(n)
  }
  return filterEditablePaths(out)
}

function stringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return normPaths(v.filter((x): x is string => typeof x === 'string'))
}

export function parseClassificationFromPayload(
  data: Record<string, unknown>
): PlanFileClassification {
  return {
    readExistingFiles: stringArray(data.read_existing_files),
    editExistingFiles: stringArray(data.edit_existing_files),
    createNewFiles: stringArray(data.create_new_files),
  }
}

/** Infer buckets from legacy filesLikelyChanged + steps when model omits classification arrays. */
export function inferClassificationFromLegacy(plan: AgentPlan): PlanFileClassification {
  const readExistingFiles: string[] = []
  const editExistingFiles: string[] = []
  const createNewFiles: string[] = []

  for (const f of plan.filesLikelyChanged) {
    const p = normalizeRepoPath(f.path)
    if (!p) continue
    if (f.newFile) createNewFiles.push(p)
    else editExistingFiles.push(p)
  }

  return {
    readExistingFiles: normPaths(readExistingFiles),
    editExistingFiles: normPaths(editExistingFiles),
    createNewFiles: normPaths(createNewFiles),
  }
}

/** Merge explicit classification arrays with legacy plan fields. */
export function normalizePlanWithClassification(plan: AgentPlan): AgentPlan {
  const fromPlan = plan.fileClassification ?? {
    readExistingFiles: [],
    editExistingFiles: [],
    createNewFiles: [],
  }
  const legacy = inferClassificationFromLegacy(plan)

  const readExistingFiles = normPaths([
    ...fromPlan.readExistingFiles,
    ...legacy.readExistingFiles,
  ])
  const createNewFiles = normPaths([
    ...fromPlan.createNewFiles,
    ...legacy.createNewFiles,
    ...plan.filesLikelyChanged.filter((f) => f.newFile).map((f) => f.path),
  ])
  const createSet = new Set(createNewFiles)
  const editExistingFiles = normPaths([
    ...fromPlan.editExistingFiles,
    ...legacy.editExistingFiles.filter((p) => !createSet.has(p)),
    ...plan.filesLikelyChanged
      .filter((f) => !f.newFile)
      .map((f) => f.path)
      .filter((p) => !createSet.has(normalizeRepoPath(p))),
  ])

  const allPaths = new Set([
    ...readExistingFiles,
    ...editExistingFiles,
    ...createNewFiles,
  ])

  const filesLikelyChanged: AgentPlanFile[] = []
  for (const p of editExistingFiles) {
    const prev = plan.filesLikelyChanged.find(
      (f) => normalizeRepoPath(f.path) === p
    )
    filesLikelyChanged.push({
      path: p,
      reason: prev?.reason ?? 'Edit existing file',
      risk: prev?.risk ?? 'medium',
      newFile: false,
    })
  }
  for (const p of createNewFiles) {
    const prev = plan.filesLikelyChanged.find(
      (f) => normalizeRepoPath(f.path) === p
    )
    filesLikelyChanged.push({
      path: p,
      reason: prev?.reason ?? 'Create new file',
      risk: prev?.risk ?? 'low',
      newFile: true,
    })
  }

  return {
    ...plan,
    fileClassification: {
      readExistingFiles,
      editExistingFiles,
      createNewFiles,
    },
    filesLikelyChanged,
    steps: plan.steps.map((s) => ({
      ...s,
      files: normPaths(
        (s.files ?? []).filter((f) => {
          const n = normalizeRepoPath(f)
          return n && allPaths.has(n)
        })
      ),
    })),
  }
}

export function getPlanCreatePaths(plan: AgentPlan): string[] {
  const normalized = normalizePlanWithClassification(plan)
  return normalized.fileClassification?.createNewFiles ?? []
}

export function getPlanEditPaths(plan: AgentPlan): string[] {
  const normalized = normalizePlanWithClassification(plan)
  return normalized.fileClassification?.editExistingFiles ?? []
}

function collectReferencedPaths(plan: AgentPlan): string[] {
  const cls = plan.fileClassification
  const out = [
    ...(cls?.readExistingFiles ?? []),
    ...(cls?.editExistingFiles ?? []),
    ...(cls?.createNewFiles ?? []),
    ...plan.filesLikelyChanged.map((f) => f.path),
    ...plan.steps.flatMap((s) => s.files ?? []),
  ]
  return normPaths(out)
}

/**
 * Validate file buckets against disk inventory.
 * Missing paths are blocked only in read/edit buckets; allowed in create_new_files.
 */
export function validatePlannerFileReferences(
  plan: AgentPlan,
  fileMap: ProjectFileMap,
  catalog?: IndexedPathCatalog,
  task?: string
): PlanFileValidationResult {
  const referencedBeforeNormalize = collectReferencedPaths(plan)
  const normalized = normalizePlanWithClassification(plan)
  const cls = normalized.fileClassification!
  const readExisting = [...cls.readExistingFiles]
  const editExisting = [...cls.editExistingFiles]
  const createNew = [...cls.createNewFiles]
  const scheduledCreations = new Set(createNew)

  const blocked: { path: string; reason: string }[] = []
  const unclassified: { path: string; reason: string }[] = []

  const inBucket = (p: string) =>
    readExisting.includes(p) ||
    editExisting.includes(p) ||
    createNew.includes(p)

  for (const p of readExisting) {
    if (isHallucinatedNumberedComponentPath(p)) {
      blocked.push({ path: p, reason: 'Hallucinated numbered component path' })
      continue
    }
    if (!fileMap.existingPaths.has(p)) {
      blocked.push({
        path: p,
        reason: 'read_existing_files — file must exist on disk',
      })
    }
  }

  for (const p of editExisting) {
    if (isHallucinatedNumberedComponentPath(p)) {
      blocked.push({ path: p, reason: 'Hallucinated numbered component path' })
      continue
    }
    if (scheduledCreations.has(p)) continue
    if (!fileMap.existingPaths.has(p)) {
      blocked.push({
        path: p,
        reason: 'edit_existing_files — file must exist (or move to create_new_files)',
      })
    }
  }

  for (const p of createNew) {
    if (isHallucinatedNumberedComponentPath(p)) {
      blocked.push({ path: p, reason: 'Hallucinated numbered component path' })
      continue
    }
    if (catalog) {
      const check = validateProposedNewFilePath(p, catalog, task)
      if (!check.ok) {
        blocked.push({ path: p, reason: check.reason ?? 'Invalid new file path' })
      }
    }
  }

  for (const p of referencedBeforeNormalize) {
    if (inBucket(p)) continue
    if (isHallucinatedNumberedComponentPath(p)) {
      blocked.push({ path: p, reason: 'Hallucinated numbered component path' })
      continue
    }
    if (!fileMap.existingPaths.has(p)) {
      unclassified.push({
        path: p,
        reason:
          'Referenced but not classified — add to create_new_files, edit_existing_files, or read_existing_files',
      })
    }
  }

  const needsReplan = unclassified.length > 0 && blocked.length === 0
  const valid = blocked.length === 0 && unclassified.length === 0

  return {
    valid,
    needsReplan,
    blocked,
    unclassified,
    readExisting,
    editExisting,
    createNew,
    scheduledCreations,
  }
}

export function formatPlanValidationRetryNote(
  result: PlanFileValidationResult,
  fileMap: ProjectFileMap
): string {
  const sample = [...fileMap.existingPaths].sort().slice(0, 40)
  if (result.needsReplan && result.unclassified.length) {
    const lines = result.unclassified.map((u) => `- ${u.path}: ${u.reason}`).join('\n')
    return `Replan required — classify every file path explicitly:
${lines}

Use this JSON shape:
"read_existing_files": ["paths that exist and you will only read"],
"edit_existing_files": ["paths that exist and you will modify"],
"create_new_files": ["paths that do NOT exist yet and must be created"]

Verified existing paths (sample):
${sample.join('\n')}`
  }

  const blockedLines = result.blocked
    .map((b) => `- ${b.path}: ${b.reason}`)
    .join('\n')
  return `Blocked invalid file references:
${blockedLines}

Verified existing paths:
${sample.join('\n')}`
}

export function buildPlanClassificationDiagnostics(
  fileMap: ProjectFileMap,
  validation: PlanFileValidationResult
): {
  filesDiscovered: string[]
  filesToCreate: string[]
  filesToEdit: string[]
  filesToRead: string[]
  plannerReferencesBlocked: { path: string; reason: string }[]
  filesMissing: string[]
} {
  return {
    filesDiscovered: [...fileMap.existingPaths].sort(),
    filesToCreate: validation.createNew,
    filesToEdit: validation.editExisting,
    filesToRead: validation.readExisting,
    plannerReferencesBlocked: [
      ...validation.blocked,
      ...validation.unclassified.map((u) => ({
        path: u.path,
        reason: `unclassified: ${u.reason}`,
      })),
    ],
    filesMissing: validation.unclassified.map((u) => u.path),
  }
}
