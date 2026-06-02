/**
 * Phase C — SaaS-scale blueprint expansion.
 *
 * The constrained single-pass blueprint planner intentionally stays small
 * (<=~25 files). CRM / dashboard / admin / multi-route SaaS products need far
 * more files, generated feature-by-feature. This expands such a prompt into a
 * dependency-organized file plan (entities × screens + shared foundation) that
 * the chunked-generation planner can emit route-by-route / screen-by-screen.
 *
 * Pure + dependency-free for unit-testing.
 */

import {
  planChunkedGeneration,
  recommendsChunkedGeneration,
  SAAS_SCALE_MAX_FILES,
  type ChunkedGenerationPlan,
  type GenerationFileSpec,
} from '@/lib/agent/chunked-generation-plan'

export interface SaaSScaleBlueprint {
  productType: 'crm' | 'dashboard' | 'admin' | 'saas' | 'generic'
  entities: string[]
  features: string[]
  routes: string[]
  files: GenerationFileSpec[]
}

// Strong product-type signals that unambiguously imply a large, multi-route
// product. Deliberately excludes the bare word "dashboard" (a single analytics
// screen on an otherwise small app — e.g. "expense tracker with a dashboard" —
// must NOT be treated as SaaS-scale).
const SAAS_SIGNALS =
  /\b(crm|admin\s*panel|admin\s*dashboard|saas|back\s*office|multi[-\s]?route|enterprise\s+(platform|app|application)|management\s+system|customer\s+portal)\b/i

const KNOWN_ENTITIES = [
  'contacts',
  'leads',
  'deals',
  'customers',
  'accounts',
  'companies',
  'invoices',
  'payments',
  'orders',
  'products',
  'tickets',
  'tasks',
  'projects',
  'users',
  'teams',
  'reports',
  'campaigns',
  'subscriptions',
]

/** Heuristic: is this prompt asking for a large, multi-route product? */
export function detectSaaSScale(objective: string): boolean {
  const lower = objective.toLowerCase()
  if (SAAS_SIGNALS.test(lower)) return true
  // Many distinct entities mentioned also implies scale.
  const hits = KNOWN_ENTITIES.filter((e) => lower.includes(e.slice(0, -1)))
  return hits.length >= 3
}

function detectProductType(objective: string): SaaSScaleBlueprint['productType'] {
  const l = objective.toLowerCase()
  if (/\bcrm\b|customer relationship/.test(l)) return 'crm'
  if (/admin\s*(panel|dashboard)|back\s*office/.test(l)) return 'admin'
  if (/\bdashboard\b/.test(l)) return 'dashboard'
  if (/\bsaas\b|platform|portal/.test(l)) return 'saas'
  return 'generic'
}

function singular(entity: string): string {
  if (entity.endsWith('ies')) return entity.slice(0, -3) + 'y'
  if (entity.endsWith('s')) return entity.slice(0, -1)
  return entity
}

function pascal(word: string): string {
  return word
    .split(/[-_\s]/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('')
}

export function detectEntities(objective: string): string[] {
  const lower = objective.toLowerCase()
  const found = KNOWN_ENTITIES.filter((e) => lower.includes(singular(e)))
  const unique = [...new Set(found)]
  if (unique.length > 0) return unique
  // Sensible default product surface so a vague "build a CRM" still scales.
  return ['contacts', 'deals', 'tasks', 'reports']
}

/** Foundation + shared scaffolding common to all SaaS-scale products. */
function foundationFiles(): GenerationFileSpec[] {
  return [
    { path: 'src/main.tsx', role: 'entry' },
    { path: 'src/App.tsx', role: 'entry' },
    { path: 'src/index.css', role: 'styles' },
    { path: 'src/types/models.ts', role: 'types' },
    { path: 'src/routes/router.tsx', role: 'route' },
    { path: 'src/lib/api.ts', role: 'lib' },
    { path: 'src/lib/storage.ts', role: 'lib' },
    { path: 'src/hooks/useLocalStorage.ts', role: 'lib' },
    { path: 'src/contexts/AuthContext.tsx', role: 'lib' },
    { path: 'src/components/layout/AppLayout.tsx', role: 'component' },
    { path: 'src/components/layout/Sidebar.tsx', role: 'component' },
    { path: 'src/components/layout/TopBar.tsx', role: 'component' },
    { path: 'src/components/ui/Button.tsx', role: 'component' },
    { path: 'src/components/ui/Card.tsx', role: 'component' },
    { path: 'src/components/ui/Table.tsx', role: 'component' },
    { path: 'src/components/ui/Modal.tsx', role: 'component' },
    { path: 'src/pages/Dashboard.tsx', role: 'route' },
    { path: 'src/pages/Settings.tsx', role: 'route' },
    { path: 'src/pages/Login.tsx', role: 'route' },
  ]
}

/** Per-entity feature files (page, list, form, detail, card, hook, service, types). */
function entityFiles(entity: string): GenerationFileSpec[] {
  const e = entity.toLowerCase()
  const E = pascal(singular(entity))
  return [
    { path: `src/features/${e}/${E}Page.tsx`, role: 'route' },
    { path: `src/features/${e}/${E}List.tsx`, role: 'component' },
    { path: `src/features/${e}/${E}Form.tsx`, role: 'component' },
    { path: `src/features/${e}/${E}Detail.tsx`, role: 'component' },
    { path: `src/features/${e}/${E}Card.tsx`, role: 'component' },
    { path: `src/features/${e}/use${E}.ts`, role: 'lib' },
    { path: `src/services/${E}Service.ts`, role: 'service' },
    { path: `src/types/${e}.ts`, role: 'types' },
  ]
}

/**
 * Expand a SaaS-scale prompt into a full file plan. The number of entities is
 * bounded so the plan never exceeds the SaaS file ceiling.
 */
export function inferSaaSScaleBlueprint(objective: string): SaaSScaleBlueprint {
  const productType = detectProductType(objective)
  let entities = detectEntities(objective)

  const foundation = foundationFiles()
  // Cap entities so foundation + entities*8 stays within the ceiling.
  const maxEntities = Math.max(
    2,
    Math.floor((SAAS_SCALE_MAX_FILES - foundation.length) / 8)
  )
  entities = entities.slice(0, maxEntities)

  const files: GenerationFileSpec[] = [...foundation]
  for (const e of entities) files.push(...entityFiles(e))

  const routes = [
    'dashboard',
    'settings',
    'login',
    ...entities.map((e) => e.toLowerCase()),
  ]
  const features = entities.map((e) => pascal(singular(e)))

  return { productType, entities, features, routes, files }
}

export interface SaaSScaleGenerationPlan {
  blueprint: SaaSScaleBlueprint
  chunkPlan: ChunkedGenerationPlan
  /** True when chunked generation is warranted (over single-pass ceiling). */
  useChunkedGeneration: boolean
}

/** Compose the SaaS blueprint with the dependency-ordered chunk plan. */
export function planSaaSScaleGeneration(
  objective: string,
  opts?: { maxFilesPerChunk?: number }
): SaaSScaleGenerationPlan {
  const blueprint = inferSaaSScaleBlueprint(objective)
  const chunkPlan = planChunkedGeneration({
    files: blueprint.files,
    maxFilesPerChunk: opts?.maxFilesPerChunk,
  })
  return {
    blueprint,
    chunkPlan,
    useChunkedGeneration: recommendsChunkedGeneration(blueprint.files.length),
  }
}
