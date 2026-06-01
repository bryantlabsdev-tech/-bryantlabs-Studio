import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import type { DynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'
import {
  entityFieldsForType,
  formatGreenfieldGenerationPolicyBlock,
  validateGreenfieldGenerationPolicy,
} from '@/lib/agent/greenfield-generation-policy'
import { isGreenfieldPlatformOwnedPath } from '@/lib/agent/greenfield-canonical-files'
import { validateGreenfieldCrossFile } from '@/lib/agent/greenfield-cross-file-validation'
import { validateGreenfieldApiModule } from '@/lib/agent/greenfield-api-contract'
import {
  planRequiresAuthUser,
  validateAppAgainstProjectLibs,
  validateTypesModuleForPlan,
} from '@/lib/agent/greenfield-lib-signature-validation'

export interface GenerationContract {
  typeModulePath: string
  entityType: string
  entityFields?: readonly string[]
  plannedPaths?: string[]
  requiresAuthUser?: boolean
  objective?: string
  utilitySignatures: {
    exportToCSVArity?: number
  }
}

function toNorm(path: string): string {
  return normalizeRepoPath(path) || path
}

function hasPathBySuffix(paths: Iterable<string>, suffix: string): boolean {
  const target = suffix.toLowerCase()
  for (const p of paths) {
    const norm = toNorm(p).toLowerCase()
    if (norm === target || norm.endsWith(`/${target}`)) return true
  }
  return false
}

function pathMatchesSuffix(path: string, suffix: string): boolean {
  const norm = toNorm(path).toLowerCase()
  const target = suffix.toLowerCase()
  return norm === target || norm.endsWith(`/${target}`)
}

export function inferEntityType(objective: string): string {
  const t = objective.toLowerCase()
  if (/\bexpense\b/.test(t)) return 'Expense'
  if (/\btodo\b/.test(t)) return 'TodoItem'
  if (/\bcrm\b/.test(t)) return 'Contact'
  if (/\bplanner\b/.test(t)) return 'PlanItem'
  return 'Item'
}

export function buildGenerationContract(
  objective: string,
  blueprint: DynamicAppBlueprint,
  paths: string[]
): GenerationContract {
  const normPaths = new Set(paths.map((p) => toNorm(p)))
  const blueprintPaths = new Set(blueprint.allPaths.map((p) => toNorm(p)))
  const hasTypesModule =
    hasPathBySuffix(normPaths, 'src/types/index.ts') ||
    hasPathBySuffix(blueprintPaths, 'src/types/index.ts')
  const hasCsvLib =
    hasPathBySuffix(normPaths, 'src/lib/csv.ts') ||
    hasPathBySuffix(blueprintPaths, 'src/lib/csv.ts')

  const entityType = inferEntityType(objective)
  const normList = [...normPaths]

  return {
    typeModulePath: hasTypesModule ? 'src/types/index.ts' : 'src/types',
    entityType,
    entityFields: entityFieldsForType(entityType),
    plannedPaths: normList,
    requiresAuthUser: planRequiresAuthUser(normList),
    objective,
    utilitySignatures: {
      exportToCSVArity: hasCsvLib ? 1 : undefined,
    },
  }
}

export function formatGenerationContractPromptBlock(
  contract: GenerationContract
): string {
  const lines = [
    'SHARED CONTRACT (must stay consistent across all generated files):',
    `- Canonical entity type: ${contract.entityType}`,
    `- Shared types module path: ${contract.typeModulePath}`,
    '- All components/libs must import from the shared types module (never invent local ./types in src/lib/*).',
    '- Use exactly one naming convention for the core entity across files.',
  ]
  if (contract.utilitySignatures.exportToCSVArity != null) {
    lines.push(
      `- exportToCSV signature: exportToCSV(expenses: ${contract.entityType}[]) (arity=${contract.utilitySignatures.exportToCSVArity})`
    )
  }
  if (contract.entityFields?.length) {
    lines.push(
      `- ${contract.entityType} fields: ${contract.entityFields.join(', ')} (use these names in api, forms, and lists)`
    )
  }
  if (hasPathBySuffix(contract.plannedPaths ?? [], 'src/lib/api.ts')) {
    lines.push(
      '- App.tsx and components must import api.ts exports by their real names (e.g. loadExpenses/saveExpenses — never invent getExpenses).'
    )
  }
  if (contract.requiresAuthUser) {
    lines.push(
      '- Export interface AuthUser { id: string; username: string } from the shared types module; auth.ts and App.tsx import AuthUser from there.'
    )
  }
  const policyPaths = contract.plannedPaths ?? []
  if (policyPaths.length) {
    lines.push('')
    lines.push(formatGreenfieldGenerationPolicyBlock(contract, policyPaths))
  }
  return lines.join('\n')
}

export interface GenerationContractValidationOpts {
  relatedFiles?: Record<string, string>
}

export function validateGeneratedFileAgainstContract(
  path: string,
  content: string,
  contract: GenerationContract,
  validationOpts?: GenerationContractValidationOpts
): string[] {
  const errors: string[] = []
  const norm = toNorm(path)

  const wrongEntityImport = content.match(
    /import\s+\{\s*Entry\s*(?:,|\})/m
  )
  if (wrongEntityImport && contract.entityType !== 'Entry') {
    errors.push(
      `contract_mismatch_entity_type: expected ${contract.entityType}, found Entry import`
    )
  }

  if (
    /(^|\/)src\/lib\/.+\.ts$/i.test(norm) &&
    /from\s+['"]\.\/types['"]/m.test(content)
  ) {
    errors.push(
      `contract_mismatch_types_import_path: src/lib files must import shared types from ${contract.typeModulePath}`
    )
  }

  if (pathMatchesSuffix(norm, contract.typeModulePath)) {
    errors.push(
      ...validateTypesModuleForPlan(content, {
        entityType: contract.entityType,
        requiresAuthUser: contract.requiresAuthUser === true,
      })
    )
  }

  if (pathMatchesSuffix(norm, 'src/lib/api.ts') && contract.objective) {
    errors.push(...validateGreenfieldApiModule(content, contract.objective))
  }

  const csvArity = contract.utilitySignatures.exportToCSVArity
  if (
    csvArity === 1 &&
    /exportToCSV\s*\(\s*[^,\n\)]+(?:.|\n){0,80},\s*[^)\n]+\)/m.test(content)
  ) {
    errors.push('contract_mismatch_exportToCSV_arity: expected 1 argument')
  }

  errors.push(
    ...validateGreenfieldGenerationPolicy(
      path,
      content,
      contract,
      contract.plannedPaths
    )
  )

  const isAuthScreen = /\/AuthScreen\.tsx$/i.test(norm)
  if (!validationOpts?.skipCrossFileAuthChecks && isAuthScreen) {
    errors.push(
      ...validateGreenfieldCrossFile(path, content, validationOpts?.relatedFiles)
    )
  }

  if (isMainAppEntryPath(norm)) {
    errors.push(
      ...validateAppAgainstProjectLibs(content, validationOpts?.relatedFiles)
    )
  }

  return errors
}

export function buildContractRetryValidationErrors(
  path: string,
  errors: string[],
  contract: GenerationContract
): string[] {
  if (!errors.length) return []
  const norm = normalizeRepoPath(path) || path
  const lines: string[] = [
    `CONTRACT RETRY TARGET: ${norm}`,
    `Use shared types from: ${contract.typeModulePath}`,
    `Use canonical entity type: ${contract.entityType}`,
  ]
  if (contract.utilitySignatures.exportToCSVArity != null) {
    lines.push(
      `Use exportToCSV arity=${contract.utilitySignatures.exportToCSVArity} (single expenses array argument).`
    )
  }
  lines.push(
    'Fix ONLY these contract mismatches in this file:'
  )
  for (const e of errors) {
    lines.push(`- ${e}`)
  }
  return lines
}
