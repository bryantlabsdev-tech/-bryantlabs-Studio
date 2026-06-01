import { normalizeRepoPath } from '@/lib/repo/source-quality'
import type { GenerationContract } from '@/lib/agent/generation-contract'
import { supportsExpenseTrackerCanonicalProfile } from '@/lib/agent/greenfield-canonical-files'

/** Runtime npm imports allowed in generated greenfield apps (scaffold provides these). */
export const GREENFIELD_ALLOWED_NPM_IMPORTS = new Set([
  'react',
  'react-dom',
  'lucide-react',
])

const ENTITY_FIELD_SCHEMAS: Record<string, readonly string[]> = {
  Expense: ['id', 'title', 'amount', 'category', 'date'],
  TodoItem: ['id', 'title', 'done'],
  Contact: ['id', 'name', 'email'],
  PlanItem: ['id', 'title', 'date'],
  Item: ['id', 'title'],
}

export function entityFieldsForType(entityType: string): readonly string[] {
  return ENTITY_FIELD_SCHEMAS[entityType] ?? ENTITY_FIELD_SCHEMAS.Item
}

export function forbiddenAlternateTypeNames(entityType: string): string[] {
  const names = new Set<string>()
  if (entityType !== 'Entry') names.add('Entry')
  names.add(`${entityType}FormData`)
  names.add(`${entityType}Record`)
  names.add(`${entityType}Input`)
  if (entityType === 'Expense') {
    names.add('Transaction')
    names.add('Spending')
  }
  return [...names].filter((n) => n !== entityType)
}

export function formatGreenfieldGenerationPolicyBlock(
  contract: GenerationContract,
  plannedPaths: string[]
): string {
  const paths = plannedPaths.map((p) => normalizeRepoPath(p) || p)
  const fields = contract.entityFields ?? entityFieldsForType(contract.entityType)
  const fieldList = fields.join(', ')
  const pathSample =
    paths.length > 14 ?
      `${paths.slice(0, 12).join(', ')}, … (${paths.length} total)`
    : paths.join(', ')

  const canonicalNote =
    contract.objective &&
    contract.plannedPaths &&
    supportsExpenseTrackerCanonicalProfile(contract.objective, contract.plannedPaths)
      ? '- Platform-owned (do not generate in bundle): src/types/index.ts, src/lib/api.ts, src/lib/storage.ts, src/lib/auth.ts, src/lib/csv.ts, src/App.tsx — BLAI writes these.'
      : null

  return [
    'GREENFIELD GENERATION POLICY (reject if violated):',
    ...(canonicalNote ? [canonicalNote] : []),
    '- UI: native HTML elements + CSS classes only — NO shadcn, NO Radix, NO @/components/ui/*.',
    '- Imports: use relative paths to planned files only; never import paths outside the plan.',
    `- Types: export exactly one core entity \`${contract.entityType}\` in ${contract.typeModulePath} with fields: ${fieldList} (notes optional).`,
    `- Never invent alternate entity types (${forbiddenAlternateTypeNames(contract.entityType).join(', ')}).`,
    '- src/lib/* must import types from the shared types module (never ./types).',
    '- Icons: lucide-react is allowed; do not add other npm UI libraries.',
    '- AuthScreen: call login() with the same arity/return type as src/lib/auth.ts (often login(username) returning AuthUser).',
    '- API: when using localStorage, export synchronous loadExpenses/saveExpenses/addExpense/updateExpense/deleteExpense — never async fetchExpenses/createExpense mocks.',
    '- Do not reference npm packages except react, react-dom, lucide-react.',
    `Planned files: ${pathSample}`,
  ].join('\n')
}

function pathMatchesSuffix(path: string, suffix: string): boolean {
  const norm = (normalizeRepoPath(path) || path).toLowerCase()
  const target = suffix.toLowerCase()
  return norm === target || norm.endsWith(`/${target}`)
}

function collectExternalImports(content: string): string[] {
  const mods: string[] = []
  const re = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content)) !== null) {
    const spec = m[1]
    if (!spec.startsWith('.') && !spec.startsWith('/')) mods.push(spec)
  }
  return mods
}

export function validateGreenfieldGenerationPolicy(
  path: string,
  content: string,
  contract: GenerationContract,
  plannedPaths?: string[]
): string[] {
  const errors: string[] = []
  const norm = normalizeRepoPath(path) || path

  if (/@\/components\/ui\//.test(content)) {
    errors.push(
      'greenfield_policy_forbidden_import: @/components/ui/* (shadcn) is not in the plan — use native HTML + CSS'
    )
  }
  if (/from\s+['"]@\/components\//.test(content)) {
    errors.push(
      'greenfield_policy_forbidden_import: @/components/* paths are not scaffolded'
    )
  }

  if (
    contract.entityType === 'Expense' &&
    /import\s+\{[^}]*\bEntry\b/.test(content)
  ) {
    errors.push(
      'greenfield_policy_entity_import: import Expense from the shared types module, not Entry'
    )
  }

  for (const alt of forbiddenAlternateTypeNames(contract.entityType)) {
    const typeUse = new RegExp(`\\b${alt}\\b`)
    if (typeUse.test(content)) {
      errors.push(
        `greenfield_policy_forbidden_type: use ${contract.entityType} only, not ${alt}`
      )
    }
  }

  for (const mod of collectExternalImports(content)) {
    const base = mod.split('/')[0] ?? mod
    if (!GREENFIELD_ALLOWED_NPM_IMPORTS.has(base)) {
      errors.push(
        `greenfield_policy_forbidden_npm_import: "${mod}" is not in scaffold dependencies`
      )
    }
  }

  if (/\/EntryForm\.tsx$/i.test(norm)) {
    if (
      /const\s+CATEGORIES\s*=\s*\[/.test(content) &&
      !/import\s+.*\bCategory\b/.test(content) &&
      !/import\s+.*\bCATEGORIES\b/.test(content)
    ) {
      errors.push(
        'greenfield_policy_entryform_categories: import Category and CATEGORIES from the shared types module instead of a local string array'
      )
    }
  }

  if (/\/csv\.ts$/i.test(norm)) {
    const looseCategoryAssign =
      /\bcategory:\s*(?:fields|parts)\[\d+\](?:\s*\|\|\s*['"][^'"]+['"])?/.test(
        content
      )
    if (
      looseCategoryAssign &&
      !/\bcategory:\s*(?:fields|parts)\[\d+\][^,\n]*\s+as\s+Category\b/.test(
        content
      ) &&
      /\bCategory\b/.test(content)
    ) {
      errors.push(
        'greenfield_policy_csv_category: cast CSV category as Category (e.g. category: parts[3] as Category)'
      )
    }
  }

  if (pathMatchesSuffix(norm, contract.typeModulePath)) {
    const fields = contract.entityFields ?? entityFieldsForType(contract.entityType)
    for (const field of fields) {
      const fieldRe = new RegExp(`\\b${field}\\??\\s*:`)
      if (!fieldRe.test(content)) {
        errors.push(
          `greenfield_policy_types_missing_field: ${contract.entityType} must include "${field}"`
        )
      }
    }
  }

  if (plannedPaths?.length) {
    const planned = new Set(plannedPaths.map((p) => normalizeRepoPath(p) || p))
    const aliasImport = content.match(/from\s+['"](@\/[^'"]+)['"]/g)
    if (aliasImport) {
      for (const line of aliasImport) {
        const m = line.match(/['"](@\/[^'"]+)['"]/)
        const spec = m?.[1]
        if (!spec) continue
        const rel = spec.replace(/^@\//, 'src/')
        const exists = [...planned].some(
          (p) => p === rel || p.endsWith(`/${rel.split('/').pop()}`)
        )
        if (!exists && spec.includes('/components/ui')) {
          errors.push(
            `greenfield_policy_unplanned_alias: ${spec} is not in the generation plan`
          )
        }
      }
    }
  }

  return errors
}
