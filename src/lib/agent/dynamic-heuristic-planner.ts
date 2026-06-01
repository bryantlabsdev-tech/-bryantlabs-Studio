/**
 * Prompt-driven greenfield planning — no app-name catalogs.
 * Used when the LLM planner times out or returns invalid JSON.
 */

export type EstimatedComplexity =
  | 'tiny'
  | 'simple'
  | 'crud'
  | 'dashboard'
  | 'multi_screen'
  | 'production'

/** User-facing complexity tier for file-count budgeting. */
export type ComplexityScore = 'tiny' | 'small' | 'medium' | 'large'

export type FileJustification =
  | 'app_shell'
  | 'global_styles'
  | 'reusable_component'
  | 'shared_utility'
  | 'routing_boundary'
  | 'feature_module'

export interface PromptFeatureFlags {
  form: boolean
  list: boolean
  edit: boolean
  delete: boolean
  dashboard: boolean
  stats: boolean
  search: boolean
  filter: boolean
  settings: boolean
  auth: boolean
  csv: boolean
  chart: boolean
  multiScreen: boolean
  types: boolean
  api: boolean
  validation: boolean
  storage: boolean
  detail: boolean
}

export interface PromptFeatureExtraction {
  flags: PromptFeatureFlags
  /** Number of distinct feature signals detected. */
  count: number
  productionReady: boolean
}

/** Upper bound for any greenfield bundle plan. */
export const GREENFIELD_ABSOLUTE_MAX_PLANNED_FILES = 30

/** Legacy internal bounds — used only for estimateAppComplexity hints. */
const COMPLEXITY_FILE_BOUNDS: Record<EstimatedComplexity, { min: number; max: number }> = {
  tiny: { min: 2, max: 4 },
  simple: { min: 3, max: 5 },
  crud: { min: 4, max: 8 },
  dashboard: { min: 8, max: 14 },
  multi_screen: { min: 10, max: 20 },
  production: { min: 6, max: 12 },
}

/** File-count ranges by complexity score (minimize by default). */
export const COMPLEXITY_SCORE_FILE_BOUNDS: Record<
  ComplexityScore,
  { min: number; max: number }
> = {
  tiny: { min: 2, max: 4 },
  small: { min: 3, max: 8 },
  medium: { min: 8, max: 20 },
  large: { min: 20, max: 30 },
}

export const PLANNER_FILE_COUNT_TOLERANCE = 0.25

export function extractPromptFeatures(objective: string): PromptFeatureExtraction {
  const lower = objective.toLowerCase()
  const flags: PromptFeatureFlags = {
    form: /\b(?:form|input|entry|submit|create|add)\b/.test(lower),
    list: /\b(?:list|history|table|log|record|feed|entries|expenses?)\b/.test(lower),
    edit: /\b(?:edit|update|modify)\b/.test(lower),
    delete: /\b(?:delete|remove|trash)\b/.test(lower),
    dashboard: /\b(?:dashboard|overview)\b/.test(lower),
    stats: /\b(?:stat|metrics?|totals?|spent|analytics|summary|kpi)\b/.test(lower),
    search: /\b(?:search|query|find)\b/.test(lower),
    filter: /\b(?:filter|sort)\b/.test(lower),
    settings: /\b(?:settings|preferences|config)\b/.test(lower),
    auth: /\b(?:auth|login|signup|sign[- ]?in|user|role|permission)\b/.test(lower),
    csv: /\b(?:csv|export|import)\b/.test(lower),
    chart: /\b(?:chart|graph|plot|visualization)\b/.test(lower),
    multiScreen:
      /\b(?:multi[- ]?screen|multiple pages|multiple screens|several screens|router|routing|navigation|tabs?)\b/.test(
        lower
      ) || /\bpages?\b/.test(lower),
    types: /\b(?:type|interface|model|schema|entity)\b/.test(lower),
    api: /\b(?:api|backend|server|rest|graphql|fetch|axios)\b/.test(lower),
    validation: /\b(?:validat|zod|yup|schema check)\b/.test(lower),
    storage: /\b(?:localstorage|persist|save|storage)\b/.test(lower),
    detail: /\b(?:detail|profile|view|card)\b/.test(lower),
  }

  const count = Object.values(flags).filter(Boolean).length
  const productionReady =
    /\bproduction[- ]?ready\b/i.test(objective) &&
    !/\b(?:simple|mvp|minimal)\b/i.test(objective)

  return { flags, count, productionReady }
}

export function estimateAppComplexity(
  objective: string,
  extraction: PromptFeatureExtraction
): EstimatedComplexity {
  const lower = objective.toLowerCase()
  const { flags, count, productionReady } = extraction
  const preferMinimal = /\b(?:simple|mvp|minimal|basic)\b/i.test(objective)

  const enterpriseApp =
    /\b(?:crm|erp|saas|platform|project management|inventory system|admin panel|marketplace|workflow)\b/.test(
      lower
    )
  const trackerCrud =
    /\b(?:tracker|crud|manage|records|expense|habit|todo|task|inventory|contact)\b/.test(lower) ||
    (flags.form && (flags.list || flags.delete))

  if (enterpriseApp || (flags.multiScreen && count >= 4)) {
    return 'multi_screen'
  }
  if (flags.multiScreen && count >= 2) {
    return 'multi_screen'
  }
  if (flags.dashboard || (flags.stats && count >= 5 && !preferMinimal)) {
    return 'dashboard'
  }
  if (productionReady && (trackerCrud || count >= 5)) {
    return 'production'
  }
  if (productionReady) {
    return 'production'
  }
  if (preferMinimal && (trackerCrud || count >= 2)) {
    return 'simple'
  }
  if (trackerCrud && count >= 5 && !preferMinimal) {
    return 'crud'
  }
  if (trackerCrud || (flags.form && (flags.list || flags.delete || flags.edit))) {
    return preferMinimal ? 'simple' : 'crud'
  }
  if (
    /\b(?:counter|toggle|hello world|minimal|tiny|single button|click count)\b/.test(lower) &&
    count <= 2
  ) {
    return 'tiny'
  }
  if (count <= 2 && !flags.dashboard && !flags.multiScreen) {
    return 'simple'
  }
  if (count >= 7) {
    return 'dashboard'
  }
  if (count >= 4 && !preferMinimal) {
    return 'crud'
  }
  return 'simple'
}

export function complexityScoreFromEstimate(
  estimated: EstimatedComplexity,
  extraction: PromptFeatureExtraction,
  objective: string
): ComplexityScore {
  const preferMinimal = /\b(?:simple|mvp|minimal|basic)\b/i.test(objective)
  if (preferMinimal && !extraction.productionReady) {
    if (estimated === 'multi_screen' || estimated === 'dashboard') return 'medium'
    return 'small'
  }
  switch (estimated) {
    case 'tiny':
      return 'tiny'
    case 'simple':
      return 'small'
    case 'crud':
      return extraction.productionReady ? 'medium' : 'small'
    case 'dashboard':
      return 'medium'
    case 'multi_screen':
      return 'large'
    case 'production':
      return extraction.flags.multiScreen ? 'large' : 'medium'
    default:
      return 'small'
  }
}

export function estimateScreenCount(
  flags: PromptFeatureFlags,
  objective: string
): number {
  if (flags.multiScreen) {
    const pageMentions = objective.match(/\bpages?\b/gi)?.length ?? 0
    return Math.min(6, Math.max(2, pageMentions + 2))
  }
  if (flags.auth && flags.settings) return 2
  return 1
}

/** Distinct user-facing capabilities (not raw flag count). */
export function estimateStructuredFeatureCount(
  flags: PromptFeatureFlags,
  objective: string
): number {
  const lower = objective.toLowerCase()
  let n = 0
  if (flags.form) n++
  if (flags.list || flags.delete || flags.edit) n++
  if (flags.stats) n++
  if (flags.storage) n++
  if (flags.dashboard) n++
  if (flags.search || flags.filter) n++
  if (flags.settings) n++
  if (flags.auth) n++
  if (flags.chart) n++
  if (flags.csv) n++
  if (flags.multiScreen) n++
  if (/\bdark\s*mode\b/i.test(objective)) n++
  return Math.max(1, n)
}

export function recommendedFileCountForPlan(opts: {
  score: ComplexityScore
  featureCount: number
  screenCount: number
  productionReady: boolean
  preferMinimal?: boolean
  needsStorageLib?: boolean
}): number {
  const bounds = COMPLEXITY_SCORE_FILE_BOUNDS[opts.score]
  const preferMinimal =
    opts.preferMinimal ?? (opts.score === 'tiny' || opts.score === 'small')

  if (preferMinimal) {
    let count = bounds.min
    if (opts.featureCount >= 4 && opts.score === 'small') count += 1
    if (opts.needsStorageLib && opts.score === 'small') count += 1
    return Math.min(bounds.max, opts.score === 'small' ? Math.min(5, count) : count)
  }

  const span = bounds.max - bounds.min
  const bump = Math.min(span, Math.floor(opts.featureCount / 2) + Math.max(0, opts.screenCount - 1))
  let target = bounds.min + bump
  if (opts.productionReady && opts.score === 'small') {
    target = Math.max(target, 5)
  }
  return Math.min(bounds.max, Math.max(bounds.min, target))
}

export function maxAllowedPlannedFiles(recommended: number): number {
  return Math.ceil(recommended * (1 + PLANNER_FILE_COUNT_TOLERANCE))
}

export function validatePlannerFileCount(
  plannedCount: number,
  recommendedCount: number
): { ok: boolean; maxAllowed: number; overByPercent: number } {
  const maxAllowed = maxAllowedPlannedFiles(recommendedCount)
  const overByPercent =
    recommendedCount > 0
      ? Math.round(((plannedCount - recommendedCount) / recommendedCount) * 100)
      : 0
  return {
    ok: plannedCount <= maxAllowed,
    maxAllowed,
    overByPercent,
  }
}

export function justifyBlueprintPath(
  spec: { path: string; role: string; label: string },
  score: ComplexityScore
): FileJustification {
  if (spec.path.endsWith('App.tsx')) return 'app_shell'
  if (spec.path.endsWith('index.css')) return 'global_styles'
  if (spec.role === 'types') return 'shared_utility'
  if (spec.path.includes('/pages/')) return 'routing_boundary'
  if (spec.role === 'lib') return 'shared_utility'
  if (spec.role === 'component' && score !== 'tiny' && score !== 'small') {
    return 'reusable_component'
  }
  if (spec.role === 'component') return 'feature_module'
  return 'feature_module'
}

export function formatPlannerDiagnosticsLog(opts: {
  complexityScore: ComplexityScore
  estimatedScreens: number
  estimatedFeatures: number
  recommendedFileCount: number
  plannedFilesCount: number
  fileJustifications: Record<string, FileJustification>
  plannerValidationPassed: boolean
  plannerRebuildAttempt?: number
}): string {
  const justParts = Object.entries(opts.fileJustifications)
    .map(([p, j]) => `fileJustification[${p}]=${j}`)
    .join(' ')
  return (
    `plannerDiagnostics=true ` +
    `complexityScore=${opts.complexityScore} ` +
    `estimatedScreens=${opts.estimatedScreens} ` +
    `estimatedFeatures=${opts.estimatedFeatures} ` +
    `recommendedFileCount=${opts.recommendedFileCount} ` +
    `plannedFilesCount=${opts.plannedFilesCount} ` +
    `plannerValidationPassed=${opts.plannerValidationPassed} ` +
    (opts.plannerRebuildAttempt != null
      ? `plannerRebuildAttempt=${opts.plannerRebuildAttempt} `
      : '') +
    justParts
  )
}

export function minPlannedFilesForComplexity(
  complexity: EstimatedComplexity,
  productionReady: boolean
): number {
  const bounds = COMPLEXITY_FILE_BOUNDS[complexity]
  return productionReady && bounds.min < 6 ? 6 : bounds.min
}

export function maxPlannedFilesForComplexity(
  complexity: EstimatedComplexity,
  featureCount: number,
  productionReady: boolean
): number {
  const bounds = COMPLEXITY_FILE_BOUNDS[complexity]
  const span = bounds.max - bounds.min
  const bump = Math.min(span, Math.max(0, Math.floor((featureCount - 1) / 2)))
  let target = bounds.min + bump
  if (productionReady && target < 6) {
    target = 6
  }
  return Math.min(GREENFIELD_ABSOLUTE_MAX_PLANNED_FILES, Math.max(bounds.min, target))
}

export function formatDynamicHeuristicPlannerLog(opts: {
  estimatedComplexity: EstimatedComplexity
  complexityScore?: ComplexityScore
  promptFeatureCount: number
  plannedFiles: string[]
  checksCount: number
  recommendedFileCount?: number
}): string {
  const paths = opts.plannedFiles.join(',')
  return (
    `dynamicHeuristicPlanner=true ` +
    `promptFeatureCount=${opts.promptFeatureCount} ` +
    `estimatedComplexity=${opts.estimatedComplexity} ` +
    (opts.complexityScore ? `complexityScore=${opts.complexityScore} ` : '') +
    (opts.recommendedFileCount != null
      ? `recommendedFileCount=${opts.recommendedFileCount} `
      : '') +
    `plannedFilesCount=${opts.plannedFiles.length} ` +
    `plannedFiles=${paths} ` +
    `checksCount=${opts.checksCount}`
  )
}
