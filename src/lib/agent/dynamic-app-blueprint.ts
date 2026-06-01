import { sortBroadUiGenerationOrder } from '@/lib/agent/broad-ui-path-order'
import {
  complexityScoreFromEstimate,
  estimateAppComplexity,
  estimateScreenCount,
  estimateStructuredFeatureCount,
  extractPromptFeatures,
  formatDynamicHeuristicPlannerLog,
  formatPlannerDiagnosticsLog,
  justifyBlueprintPath,
  maxAllowedPlannedFiles,
  recommendedFileCountForPlan,
  validatePlannerFileCount,
  type ComplexityScore,
  type EstimatedComplexity,
  type FileJustification,
} from '@/lib/agent/dynamic-heuristic-planner'
import { extractPromptKeywords } from '@/lib/agent/generic-app-verify'
import { inferGenericScaffoldTemplate } from '@/lib/agent/generic-scaffold-template'
import type { ProjectTemplateId } from '@/lib/project-creator/types'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

/** @deprecated Use recommendedFileCount on blueprint — kept for legacy imports. */
export const GREENFIELD_MAX_PLANNED_FILES = 20

export type BlueprintFileRole = 'app' | 'styles' | 'component' | 'lib' | 'types'

export interface BlueprintFileSpec {
  path: string
  role: BlueprintFileRole
  /** Human label used in prompts and planning. */
  label: string
  /** PascalCase export for components/libs. */
  exportName?: string
}

export interface BlueprintVerificationCheck {
  id: string
  label: string
  /** At least one keyword should appear in DOM or source (case-insensitive). */
  keywords: string[]
  required: boolean
  kind: 'text' | 'form' | 'list' | 'stats' | 'action'
}

export interface DynamicAppBlueprint {
  purpose: string
  displayName: string
  screens: string[]
  files: BlueprintFileSpec[]
  features: string[]
  dataModelNotes: string[]
  storage: 'none' | 'localStorage'
  styling: { mobileFirst: boolean; darkTheme: boolean }
  verificationChecks: BlueprintVerificationCheck[]
  /** All paths in broad-ui generation order. */
  allPaths: string[]
  verificationKeywords: string[]
  stackTemplate: ProjectTemplateId
  /** Slug for logging (not a hardcoded product catalog id). */
  planId: string
  promptFeatureCount: number
  estimatedComplexity: EstimatedComplexity
  complexityScore: ComplexityScore
  recommendedFileCount: number
  estimatedScreens: number
  estimatedFeatures: number
  fileJustifications: Record<string, FileJustification>
  plannerValidationPassed: boolean
}

function extractDisplayName(objective: string): string {
  const t = objective.trim()
  const m = t.match(
    /\b(?:build|create|start|scaffold)\s+(?:a\s+)?(?:production[- ]ready\s+)?(?:mobile[- ]first\s+)?(.+?)\s+app\b/i
  )
  if (m?.[1]) {
    return m[1]
      .replace(/\bfrom\s+scratch\b/i, '')
      .trim()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ')
  }
  const named = t.match(/\b(?:build|create)\s+(?:a\s+)?([a-z][\w\s-]{2,48}?)(?:\s+from\s+scratch)?\b/i)
  if (named?.[1]) {
    return named[1]
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ')
  }
  return 'App'
}

function slugifyPlanId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 48) || 'custom_app'
}

function pascalFromLabel(label: string): string {
  return label
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('')
}

function componentSpec(path: string, label: string): BlueprintFileSpec {
  const base = path.split('/').pop()?.replace(/\.tsx$/, '') ?? 'Component'
  return {
    path,
    role: 'component',
    label,
    exportName: /^[A-Z]/.test(base) ? base : pascalFromLabel(label) || 'Component',
  }
}

function libSpec(path: string, label: string, exportName: string): BlueprintFileSpec {
  return { path, role: 'lib', label, exportName }
}

function typesSpec(): BlueprintFileSpec {
  return { path: 'src/types/index.ts', role: 'types', label: 'Shared types', exportName: undefined }
}

function shouldSplitIntoComponents(score: ComplexityScore): boolean {
  return score === 'medium' || score === 'large'
}

function shouldAddPages(score: ComplexityScore, flags: { multiScreen: boolean }): boolean {
  return flags.multiScreen && (score === 'medium' || score === 'large')
}

function shouldAddTypesFile(
  score: ComplexityScore,
  flags: { types: boolean }
): boolean {
  return flags.types && (score === 'medium' || score === 'large')
}

/** Infer screens, components, libs, and checks from the user prompt only. */
export function inferDynamicAppBlueprint(
  objective: string,
  opts?: { existingPaths?: Set<string>; plannerRebuildAttempt?: number }
): DynamicAppBlueprint {
  const maxAttempts = 3
  let blueprint: DynamicAppBlueprint | null = null
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    blueprint = inferDynamicAppBlueprintOnce(objective, {
      ...opts,
      plannerRebuildAttempt: attempt,
    })
    const validation = validatePlannerFileCount(
      blueprint.allPaths.length,
      blueprint.recommendedFileCount
    )
    if (validation.ok) {
      return {
        ...blueprint,
        plannerValidationPassed: true,
      }
    }
  }
  const minimized = minimizeBlueprintSpecs(
    blueprint!.files,
    blueprint!.recommendedFileCount,
    blueprint!.fileJustifications
  )
  const allPaths = sortBroadUiGenerationOrder(minimized.specs.map((f) => f.path))
  const finalValidation = validatePlannerFileCount(
    allPaths.length,
    blueprint!.recommendedFileCount
  )
  return {
    ...blueprint!,
    files: minimized.specs,
    allPaths,
    fileJustifications: minimized.justifications,
    plannerValidationPassed: finalValidation.ok,
  }
}

function inferDynamicAppBlueprintOnce(
  objective: string,
  opts?: { existingPaths?: Set<string>; plannerRebuildAttempt?: number }
): DynamicAppBlueprint {
  const t = objective.trim()
  const lower = t.toLowerCase()
  const displayName = extractDisplayName(objective)
  const planId = slugifyPlanId(displayName)
  const mobileFirst = /\bmobile[- ]?first\b/i.test(t) || /\bresponsive\b/i.test(t)
  const darkTheme = /\bdark\b/i.test(t) || /\bproduction[- ]ready\b/i.test(t) || true
  const wantsBackend = /\b(?:api|backend|server|database|postgres|firebase|supabase)\b/i.test(t)

  const featureExtraction = extractPromptFeatures(objective)
  const estimatedComplexity = estimateAppComplexity(objective, featureExtraction)
  const complexityScore = complexityScoreFromEstimate(
    estimatedComplexity,
    featureExtraction,
    objective
  )
  const estimatedScreens = estimateScreenCount(featureExtraction.flags, objective)
  const estimatedFeatures = estimateStructuredFeatureCount(
    featureExtraction.flags,
    objective
  )
  const preferMinimal = /\b(?:simple|mvp|minimal|basic)\b/i.test(objective)
  const rebuildAttempt = opts?.plannerRebuildAttempt ?? 0
  const strictPlan = rebuildAttempt > 0
  const splitComponents = shouldSplitIntoComponents(complexityScore) && !strictPlan
  const addPages = shouldAddPages(complexityScore, featureExtraction.flags) && !strictPlan
  const needsStorage =
    featureExtraction.flags.storage ||
    /\b(?:localstorage|persist|save)\b/i.test(objective)
  const recommendedFileCount = recommendedFileCountForPlan({
    score: complexityScore,
    featureCount: estimatedFeatures,
    screenCount: estimatedScreens,
    productionReady: featureExtraction.productionReady,
    preferMinimal: preferMinimal || strictPlan,
    needsStorageLib: needsStorage,
  })
  const maxFiles = strictPlan
    ? recommendedFileCount
    : maxAllowedPlannedFiles(recommendedFileCount)

  const storage: DynamicAppBlueprint['storage'] = wantsBackend
    ? 'none'
    : featureExtraction.flags.storage ||
        /\b(?:localstorage|persist|save|production[- ]ready)\b/i.test(t)
      ? 'localStorage'
      : 'localStorage'

  const existing = opts?.existingPaths ?? new Set<string>()
  const specs: BlueprintFileSpec[] = []
  const features: string[] = []
  const screens: string[] = ['main']
  const dataModelNotes: string[] = []
  const verificationChecks: BlueprintVerificationCheck[] = []
  const { flags } = featureExtraction

  const pushUnique = (spec: BlueprintFileSpec, opts2?: { alwaysPlan?: boolean }) => {
    const norm = normalizeRepoPath(spec.path)
    if (!norm) return
    if (!opts2?.alwaysPlan && existing.has(norm)) return
    if (specs.some((s) => normalizeRepoPath(s.path) === norm)) return
    specs.push({ ...spec, path: norm })
  }

  const addComponent = (path: string, label: string) =>
    pushUnique(componentSpec(path, label))

  const domainWords = extractPromptKeywords(objective)
  features.push(`working ${displayName} UI`, 'no placeholder scaffold')
  if (mobileFirst) features.push('mobile-first responsive layout')
  if (storage === 'localStorage') features.push('browser localStorage persistence')

  if (splitComponents) {
    if (flags.form) {
      dataModelNotes.push('primary data entry flow')
      addComponent('src/components/EntryForm.tsx', 'Primary data entry form')
    }
    if (flags.list || flags.delete || flags.edit) {
      dataModelNotes.push('list or history of records')
      addComponent(
        flags.delete || flags.edit
          ? 'src/components/ItemTable.tsx'
          : 'src/components/ItemList.tsx',
        flags.delete || flags.edit ? 'Editable item table' : 'Item list or history'
      )
    }
    if (flags.dashboard || flags.stats) {
      addComponent('src/components/SummaryPanel.tsx', 'Summary dashboard panel')
    }
    if (flags.chart) {
      addComponent('src/components/ChartPanel.tsx', 'Charts and graphs')
    }
    if (flags.search || flags.filter) {
      addComponent('src/components/SearchBar.tsx', 'Search and filter controls')
    }
    if (flags.detail) {
      addComponent('src/components/DetailPanel.tsx', 'Detail view panel')
    }
    if (flags.settings) {
      addComponent('src/components/SettingsPanel.tsx', 'Settings and preferences')
    }
    if (flags.auth) {
      dataModelNotes.push(
        'export interface AuthUser { id: string; username: string } from types module'
      )
      addComponent('src/components/AuthScreen.tsx', 'Authentication screen')
      pushUnique(libSpec('src/lib/auth.ts', 'Auth helpers', 'auth'))
    }
  }

  if (addPages) {
    screens.push('secondary', 'settings')
    addComponent('src/pages/HomePage.tsx', 'Home page')
    addComponent('src/pages/SecondaryPage.tsx', 'Secondary page')
    pushUnique(libSpec('src/lib/routes.ts', 'Route configuration', 'routes'))
  }
  if (splitComponents && flags.csv) {
    pushUnique(libSpec('src/lib/csv.ts', 'CSV import and export', 'csv'))
  }
  if (shouldAddTypesFile(complexityScore, flags)) {
    pushUnique(typesSpec())
  }
  if (splitComponents && flags.api && wantsBackend) {
    pushUnique(libSpec('src/lib/api.ts', 'API client', 'api'))
  }
  if (splitComponents && flags.validation) {
    pushUnique(libSpec('src/lib/validation.ts', 'Input validation helpers', 'validation'))
  }

  if (flags.multiScreen && screens.length < 3 && addPages) {
    screens.push('secondary')
  }

  if (domainWords.length >= 2) {
    verificationChecks.push({
      id: 'prompt_keywords',
      label: 'Prompt keywords in UI',
      keywords: domainWords.slice(0, 8),
      required: true,
      kind: 'text',
    })
  }

  if (flags.form || /\b(?:button|submit|add)\b/i.test(lower)) {
    verificationChecks.push({
      id: 'interactive',
      label: 'Interactive control present',
      keywords: ['button', 'submit', 'add', 'save'],
      required: true,
      kind: 'action',
    })
  }

  if (storage === 'localStorage' && !wantsBackend) {
    pushUnique(libSpec('src/lib/storage.ts', 'localStorage helpers', 'storage'))
    pushUnique(
      libSpec(
        'src/lib/api.ts',
        'Synchronous expense persistence (loadExpenses, saveExpenses, localStorage)',
        'api'
      )
    )
    dataModelNotes.push(
      'src/lib/api.ts: export synchronous loadExpenses(), saveExpenses(expenses), addExpense, updateExpense, deleteExpense using localStorage — not async fetchExpenses/createExpense mocks'
    )
  }
  if (
    splitComponents &&
    /\b(?:calculat|total|average|aggregate|sum)\b/i.test(lower) &&
    complexityScore !== 'small'
  ) {
    pushUnique(libSpec('src/lib/calculations.ts', 'Derived values helpers', 'calculations'))
  }

  pushUnique({ path: 'src/App.tsx', role: 'app', label: 'App root layout' }, { alwaysPlan: true })
  pushUnique({ path: 'src/index.css', role: 'styles', label: 'Global styles' }, { alwaysPlan: true })

  const capped = capBlueprintFiles(specs, maxFiles)
  const fileJustifications: Record<string, FileJustification> = {}
  for (const f of capped) {
    const norm = normalizeRepoPath(f.path)
    if (norm) fileJustifications[norm] = justifyBlueprintPath(f, complexityScore)
  }
  const allPaths = sortBroadUiGenerationOrder(capped.map((f) => f.path))

  if (verificationChecks.length === 0) {
    verificationChecks.push({
      id: 'app_title',
      label: 'App title or purpose visible',
      keywords: displayName.toLowerCase().split(/\s+/).filter((w) => w.length > 3),
      required: false,
      kind: 'text',
    })
    verificationChecks.push({
      id: 'interactive',
      label: 'Interactive control present',
      keywords: ['button', 'submit', 'add', 'save'],
      required: true,
      kind: 'action',
    })
  }

  return {
    purpose: t.slice(0, 400) || `Build ${displayName}`,
    displayName,
    screens,
    files: capped,
    features,
    dataModelNotes,
    storage,
    styling: { mobileFirst, darkTheme },
    verificationChecks,
    allPaths,
    verificationKeywords: extractPromptKeywords(objective),
    stackTemplate: inferGenericScaffoldTemplate(objective),
    planId,
    promptFeatureCount: featureExtraction.count,
    estimatedComplexity,
    complexityScore,
    recommendedFileCount,
    estimatedScreens,
    estimatedFeatures,
    fileJustifications,
    plannerValidationPassed: false,
  }
}

export function minimizeBlueprintSpecs(
  specs: BlueprintFileSpec[],
  targetCount: number,
  priorJustifications: Record<string, FileJustification>
): { specs: BlueprintFileSpec[]; justifications: Record<string, FileJustification> } {
  if (specs.length <= targetCount) {
    return { specs, justifications: priorJustifications }
  }
  const priority = (s: BlueprintFileSpec): number => {
    if (s.path.endsWith('App.tsx')) return 100
    if (s.path.endsWith('index.css')) return 99
    if (s.path.endsWith('storage.ts')) return 85
    if (s.role === 'lib') return 50
    if (s.role === 'component') return 30
    if (s.role === 'types') return 20
    if (s.path.includes('/pages/')) return 15
    return 10
  }
  const sorted = [...specs].sort((a, b) => priority(b) - priority(a))
  const kept = sorted.slice(0, targetCount)
  const ordered = sortBroadUiGenerationOrder(kept.map((f) => f.path))
    .map((p) => kept.find((f) => normalizeRepoPath(f.path) === p)!)
    .filter(Boolean)
  const justifications: Record<string, FileJustification> = {}
  for (const f of ordered) {
    const norm = normalizeRepoPath(f.path)
    if (norm) {
      justifications[norm] =
        priorJustifications[norm] ?? justifyBlueprintPath(f, 'small')
    }
  }
  return { specs: ordered, justifications }
}

/** Keep App + CSS + highest-priority modules within max file count. */
export function capBlueprintFiles(
  specs: BlueprintFileSpec[],
  max: number
): BlueprintFileSpec[] {
  if (specs.length <= max) return specs

  const priority = (s: BlueprintFileSpec): number => {
    if (s.path.endsWith('App.tsx')) return 100
    if (s.path.endsWith('index.css')) return 99
    if (s.role === 'component') return 50
    if (s.role === 'lib') return 40
    if (s.role === 'types') return 35
    return 10
  }

  const sorted = [...specs].sort((a, b) => priority(b) - priority(a))
  const kept = sorted.slice(0, max)
  return sortBroadUiGenerationOrder(kept.map((f) => f.path))
    .map((p) => kept.find((f) => normalizeRepoPath(f.path) === p)!)
    .filter(Boolean)
}

export function blueprintFileSpecsByPath(
  blueprint: DynamicAppBlueprint
): Map<string, BlueprintFileSpec> {
  const map = new Map<string, BlueprintFileSpec>()
  for (const f of blueprint.files) {
    const n = normalizeRepoPath(f.path)
    if (n) map.set(n, f)
  }
  return map
}

export function formatDynamicBlueprintLog(blueprint: DynamicAppBlueprint): string {
  return (
    `[dynamic-blueprint] planId=${blueprint.planId} complexity=${blueprint.estimatedComplexity} ` +
    `complexityScore=${blueprint.complexityScore} recommended=${blueprint.recommendedFileCount} ` +
    `features=${blueprint.promptFeatureCount} files=${blueprint.allPaths.length} ` +
    `paths=${blueprint.allPaths.join(',')} checks=${blueprint.verificationChecks.length} ` +
    `plannerValidationPassed=${blueprint.plannerValidationPassed}`
  )
}

export function formatDynamicHeuristicPlannerLogFromBlueprint(
  blueprint: DynamicAppBlueprint
): string {
  return formatDynamicHeuristicPlannerLog({
    estimatedComplexity: blueprint.estimatedComplexity,
    complexityScore: blueprint.complexityScore,
    promptFeatureCount: blueprint.promptFeatureCount,
    plannedFiles: blueprint.allPaths,
    checksCount: blueprint.verificationChecks.length,
    recommendedFileCount: blueprint.recommendedFileCount,
  })
}

export function formatPlannerDiagnosticsFromBlueprint(
  blueprint: DynamicAppBlueprint
): string {
  return formatPlannerDiagnosticsLog({
    complexityScore: blueprint.complexityScore,
    estimatedScreens: blueprint.estimatedScreens,
    estimatedFeatures: blueprint.estimatedFeatures,
    recommendedFileCount: blueprint.recommendedFileCount,
    plannedFilesCount: blueprint.allPaths.length,
    fileJustifications: blueprint.fileJustifications,
    plannerValidationPassed: blueprint.plannerValidationPassed,
  })
}
