import type { ProductIntent } from '@/lib/agent/product-intent'
import { productIntentDisplayName, inferProductIntent } from '@/lib/agent/product-intent'
import {
  inferDynamicAppBlueprint,
  type DynamicAppBlueprint,
} from '@/lib/agent/dynamic-app-blueprint'
import type { ProjectTemplateId } from '@/lib/project-creator/types'
import type { AgentPlan, AgentPlanFile } from '@/types/agent'
import { normalizePlanWithClassification } from '@/lib/agent/plan-classification'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export { sortBroadUiGenerationOrder } from '@/lib/agent/broad-ui-path-order'

/** @deprecated Use DynamicAppBlueprint — kept for callers during migration. */
export interface GenericProductBlueprint {
  productIntent: ProductIntent | string
  displayName: string
  features: string[]
  createPaths: string[]
  editPaths: string[]
  broadUiDirectPaths: string[]
  verificationKeywords: string[]
  stackTemplate: ProjectTemplateId
  /** Full dynamic blueprint for bundle generation and verification. */
  dynamic: DynamicAppBlueprint
}

export function buildGenericProductBlueprint(
  objective: string,
  opts?: { existingPaths?: Set<string> }
): GenericProductBlueprint {
  const dynamic = inferDynamicAppBlueprint(objective, opts)
  const productIntent = inferProductIntent(objective)
  const createPaths = dynamic.files
    .filter((f) => f.role !== 'app' && f.role !== 'styles')
    .map((f) => f.path)
  const editPaths = dynamic.files
    .filter((f) => f.role === 'app' || f.role === 'styles')
    .map((f) => f.path)

  return {
    productIntent,
    displayName: dynamic.displayName || productIntentDisplayName(productIntent),
    features: dynamic.features,
    createPaths,
    editPaths,
    broadUiDirectPaths: dynamic.allPaths,
    verificationKeywords: dynamic.verificationKeywords,
    stackTemplate: dynamic.stackTemplate,
    dynamic,
  }
}

export function formatBlueprintPlanningLines(blueprint: GenericProductBlueprint): string {
  const d = blueprint.dynamic
  return [
    'DYNAMIC PRODUCT BLUEPRINT (inferred from prompt):',
    `- Purpose: ${d.purpose.slice(0, 200)}`,
    `- Product: ${blueprint.displayName}`,
    `- Screens: ${d.screens.join(', ')}`,
    `- Features: ${blueprint.features.join('; ')}`,
    `- Storage: ${d.storage}`,
    `- Stack: ${blueprint.stackTemplate}`,
    `- Files (${d.allPaths.length}, ${d.estimatedComplexity}): ${d.allPaths.join(', ')}`,
    `- Verification: ${d.verificationChecks.map((c) => c.label).join('; ')}`,
    '- No hardcoded product catalog — paths inferred from user request',
  ].join('\n')
}

/** Ensure planner output includes blueprint paths when model omits them. */
export function mergeBlueprintIntoPlan(
  plan: AgentPlan,
  blueprint: GenericProductBlueprint
): AgentPlan {
  const normalized = normalizePlanWithClassification(plan)
  const cls = normalized.fileClassification ?? {
    readExistingFiles: [],
    editExistingFiles: [],
    createNewFiles: [],
  }

  const createSet = new Set(cls.createNewFiles)
  const editSet = new Set(cls.editExistingFiles)
  for (const p of blueprint.createPaths) createSet.add(p)
  for (const p of blueprint.editPaths) {
    editSet.add(p)
    createSet.delete(p)
  }

  const filesMap = new Map<string, AgentPlanFile>()
  for (const f of plan.filesLikelyChanged) {
    const n = normalizeRepoPath(f.path)
    if (n) filesMap.set(n, f)
  }
  for (const p of createSet) {
    filesMap.set(p, { path: p, reason: 'Dynamic blueprint module', risk: 'medium', newFile: true })
  }
  for (const p of editSet) {
    if (!filesMap.has(p)) {
      filesMap.set(p, { path: p, reason: 'Main entry / styles', risk: 'medium', newFile: false })
    } else {
      const cur = filesMap.get(p)!
      filesMap.set(p, { ...cur, newFile: false })
    }
  }

  return {
    ...plan,
    fileClassification: {
      readExistingFiles: cls.readExistingFiles,
      editExistingFiles: [...editSet],
      createNewFiles: [...createSet],
    },
    filesLikelyChanged: [...filesMap.values()],
  }
}

export function blueprintCreatePaths(blueprint: GenericProductBlueprint): string[] {
  return blueprint.createPaths
}
