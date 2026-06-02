import type { DomainPack } from '@/lib/agent/domain-packs/types'
import type {
  TaskRequirement,
  TaskRequirementCheck,
  TaskVerificationContext,
} from '@/lib/agent/task-verification/types'
import { containsPlaceholderScaffoldContent } from '@/lib/agent/scaffold-guard'
import { inferProductIntent } from '@/lib/agent/product-intent'
import { extractPromptKeywords } from '@/lib/agent/generic-app-verify'
import { inferDynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'
import {
  blueprintChecksToTaskRequirements,
  verifyBlueprintInDom,
  verifyBlueprintInSources,
} from '@/lib/agent/blueprint-verification'
import {
  verifyPreviewInteractions,
} from '@/lib/agent/preview-interaction-verify'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'

const GENERIC_APP_REQUIREMENTS: TaskRequirement[] = [
  { id: 'generic_app_entry', label: 'Working App.tsx entry', type: 'code', required: true },
  { id: 'generic_styles', label: 'App styles present', type: 'css', required: true },
  { id: 'generic_no_vite_demo', label: 'Default Vite demo removed', type: 'code', required: true },
  { id: 'generic_no_todo_markers', label: 'No TODO/placeholder markers', type: 'code', required: true },
  { id: 'preview_layout_changed', label: 'Layout materially changed', type: 'dom', required: true },
  { id: 'preview_button_count_reasonable', label: 'Interactive controls when needed', type: 'dom', required: false },
  { id: 'preview_no_placeholder_ui', label: 'No BLAI placeholder scaffold', type: 'dom', required: true },
  { id: 'preview_prompt_keywords', label: 'UI matches product prompt', type: 'dom', required: false },
  { id: 'preview_generic_min_content', label: 'Preview has real content', type: 'dom', required: true },
  { id: 'generic_responsive_css', label: 'Responsive/mobile CSS when requested', type: 'css', required: false },
]

const CALCULATOR_STALE = [
  'calc-shell',
  'calc-display',
  'calc-grid',
  'calc-btn',
] as const

const CALCULATOR_COMPONENT_PATHS = [
  'NumberButton.tsx',
  'OperatorButton.tsx',
  'ResultDisplay.tsx',
  'ButtonContainer.tsx',
] as const

const DEFAULT_VITE_MARKERS = [
  /count is\s*<count>/i,
  /Vite\s*\+\s*React/i,
  /click on the Vite and React logos/i,
  /Edit\s+<code>src\/App\.tsx<\/code>/i,
]

function appContent(ctx: TaskVerificationContext): string {
  return ctx.fileContents['src/App.tsx'] ?? ctx.fileContents['src/app.tsx'] ?? ''
}

function cssContent(ctx: TaskVerificationContext): string {
  return ctx.fileContents['src/index.css'] ?? ctx.fileContents['src/app.css'] ?? ''
}

export function verifyGenericApp(ctx: TaskVerificationContext): TaskRequirementCheck[] {
  const app = appContent(ctx)
  const css = cssContent(ctx)
  const checks: TaskRequirementCheck[] = []
  const wantsMobile =
    /\bmobile[- ]?first\b/i.test(ctx.objective) || /\bresponsive\b/i.test(ctx.objective)
  const keywords = extractPromptKeywords(ctx.objective)

  const hasExport = /export\s+default\s+function\s+App\s*\(/i.test(app)
  checks.push({
    id: 'generic_app_entry',
    label: 'Working App.tsx entry',
    required: true,
    passed: hasExport,
    detail: hasExport ? 'export default function App present' : 'Missing App default export',
  })

  const hasStyles = /\.[\w-]+\s*\{/.test(css) || css.trim().length > 40
  checks.push({
    id: 'generic_styles',
    label: 'App styles present',
    required: true,
    passed: hasStyles,
    detail: hasStyles ? 'Stylesheet has rules' : 'index.css missing or empty',
  })

  const viteDemoOnly = DEFAULT_VITE_MARKERS.filter((re) => re.test(app)).length >= 2
  checks.push({
    id: 'generic_no_vite_demo',
    label: 'Default Vite demo removed',
    required: true,
    passed: !viteDemoOnly,
    detail: viteDemoOnly ? 'Still contains default Vite starter markup' : 'Custom app markup',
  })

  const todoMarkers = /\bTODO\b|\bFIXME\b|\bplaceholder\b/i.test(app + css)
  const blaiScaffold = containsPlaceholderScaffoldContent(app)
  checks.push({
    id: 'generic_no_todo_markers',
    label: 'No TODO/placeholder markers',
    required: true,
    passed: !todoMarkers && !blaiScaffold,
    detail:
      blaiScaffold ?
        'BLAI placeholder scaffold detected'
      : todoMarkers ?
        'TODO/placeholder text in sources'
      : 'No placeholder markers',
  })

  for (const stale of CALCULATOR_STALE) {
    if (new RegExp(stale.replace('-', '\\-')).test(app) || new RegExp(stale).test(css)) {
      checks.push({
        id: `no_stale_${stale}`,
        label: `No calculator class ${stale}`,
        required: false,
        passed: false,
        detail: `Calculator class ${stale} should not appear in a generic app (informational)`,
      })
    }
  }

  if (wantsMobile) {
    const hasMedia = /@media\s*\(/i.test(css)
    checks.push({
      id: 'generic_responsive_css',
      label: 'Responsive/mobile CSS',
      required: true,
      passed: hasMedia,
      detail: hasMedia ? '@media rules present' : 'Missing @media responsive rules',
    })
  }

  if (keywords.length > 0) {
    const blob = `${app}\n${css}`.toLowerCase()
    const hits = keywords.filter((k) => blob.includes(k.toLowerCase()))
    checks.push({
      id: 'preview_prompt_keywords',
      label: 'UI matches product prompt',
      required: false,
      passed: hits.length >= Math.min(2, keywords.length),
      detail: `Matched keywords: ${hits.join(', ') || 'none'}`,
    })
  }

  return checks
}

export const genericPack: DomainPack = {
  id: 'generic',
  appIntent: 'generic_react_app',
  profileId: 'generic_react_ui',
  outcomeChecklistId: 'generic_app',
  requiredClassNames: [],
  forbiddenClassNames: CALCULATOR_STALE,
  forbiddenComponentPaths: CALCULATOR_COMPONENT_PATHS,
  detect() {
    return { confidence: 0, reason: null }
  },
  extractRequirements(objective: string) {
    const wantsMobile =
      /\bmobile[- ]?first\b/i.test(objective) || /\bresponsive\b/i.test(objective)
    const base = GENERIC_APP_REQUIREMENTS.map((r) => {
      if (r.id === 'generic_responsive_css') return { ...r, required: wantsMobile }
      if (r.id === 'preview_generic_min_content') return { ...r, required: true }
      if (r.id === 'preview_button_count_reasonable') {
        const wantsControls =
          /\bform\b/i.test(objective) ||
          /\binput\b/i.test(objective) ||
          /\bbutton\b/i.test(objective) ||
          /\btracker\b/i.test(objective)
        return { ...r, required: wantsControls }
      }
      return { ...r }
    })
    if (isGreenfieldCreatePrompt(objective)) {
      const blueprint = inferDynamicAppBlueprint(objective)
      return [...base, ...blueprintChecksToTaskRequirements(blueprint)]
    }
    return base
  },
  verify(ctx) {
    const sourceChecks = verifyGenericApp(ctx)
    if (!isGreenfieldCreatePrompt(ctx.objective)) return sourceChecks
    const blueprint = inferDynamicAppBlueprint(ctx.objective)
    const blueprintSource = verifyBlueprintInSources(blueprint, ctx.fileContents)
    const domChecks = ctx.previewDom
      ? verifyBlueprintInDom(blueprint, ctx.previewDom)
      : []
    const interactionChecks = ctx.previewDom
      ? verifyPreviewInteractions(ctx.previewDom, ctx.objective)
      : []
    const byId = new Map(sourceChecks.map((c) => [c.id, c]))
    for (const c of [...blueprintSource, ...domChecks, ...interactionChecks]) {
      byId.set(c.id, c)
    }
    return [...byId.values()]
  },
}
