import type {
  BlueprintVerificationCheck,
  DynamicAppBlueprint,
} from '@/lib/agent/dynamic-app-blueprint'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import type { TaskRequirement, TaskRequirementCheck } from '@/lib/agent/task-verification/types'

export function blueprintChecksToTaskRequirements(
  blueprint: DynamicAppBlueprint
): TaskRequirement[] {
  return blueprint.verificationChecks.map((c) => ({
    id: `blueprint_${c.id}`,
    label: c.label,
    type: 'dom' as const,
    required: c.required,
    verifier: 'blueprint_check',
  }))
}

function domSnapshotBlob(snapshot: PreviewDomSnapshot): string {
  return [
    ...(snapshot.visibleText ?? []),
    ...snapshot.buttons.map((b) => [b.text, b.ariaLabel].filter(Boolean).join(' ')),
    ...snapshot.inputs.map((i) =>
      [i.placeholder, i.ariaLabel, i.value].filter(Boolean).join(' ')
    ),
    ...Object.keys(snapshot.classCounts ?? {}),
  ]
    .join('\n')
    .toLowerCase()
}

export function verifyBlueprintCheck(
  check: BlueprintVerificationCheck,
  blob: string
): TaskRequirementCheck {
  const lower = blob.toLowerCase()
  const hits = check.keywords.filter((k) => k.length > 1 && lower.includes(k.toLowerCase()))
  const minHits =
    check.kind === 'action' ? 1 : check.required ? 1 : Math.min(1, check.keywords.length)
  const passed = hits.length >= minHits
  return {
    id: `blueprint_${check.id}`,
    label: check.label,
    required: check.required,
    passed,
    detail: passed
      ? `Matched: ${hits.join(', ')}`
      : `Expected one of: ${check.keywords.slice(0, 8).join(', ')}`,
  }
}

export function verifyBlueprintInSources(
  blueprint: DynamicAppBlueprint,
  fileContents: Record<string, string>
): TaskRequirementCheck[] {
  const blob = Object.values(fileContents).join('\n')
  const checks = blueprint.verificationChecks.map((c) => verifyBlueprintCheck(c, blob))

  for (const spec of blueprint.files) {
    const content = fileContents[spec.path] ?? ''
    const minLen = spec.role === 'styles' ? 30 : 80
    checks.push({
      id: `blueprint_file_${spec.path.replace(/\//g, '_')}`,
      label: `Source file ${spec.path}`,
      required: true,
      passed: content.trim().length >= minLen,
      detail:
        content.trim().length >= minLen
          ? `${content.length} chars`
          : `Missing or empty: ${spec.path}`,
    })
  }

  const app = fileContents['src/App.tsx'] ?? ''
  if (blueprint.files.some((f) => f.path === 'src/App.tsx')) {
    checks.push({
      id: 'blueprint_app_exports',
      label: 'App.tsx default export',
      required: true,
      passed: /export\s+default\s+function\s+App\s*\(/i.test(app),
      detail: /export\s+default\s+function\s+App\s*\(/i.test(app)
        ? 'export default function App'
        : 'Missing App default export',
    })
    const componentPaths = blueprint.files
      .filter((f) => f.role === 'component')
      .map((f) => f.path.replace(/^src\//, './').replace(/\.tsx$/, ''))
    for (const imp of componentPaths) {
      const needle = imp.replace('./components/', '')
      checks.push({
        id: `blueprint_import_${needle}`,
        label: `App imports ${needle}`,
        required: false,
        passed: app.includes(needle) || app.includes(imp),
        detail: app.includes(needle) ? `references ${needle}` : `optional import ${needle}`,
      })
    }
  }

  return checks
}

export function verifyBlueprintInDom(
  blueprint: DynamicAppBlueprint,
  snapshot: PreviewDomSnapshot | null
): TaskRequirementCheck[] {
  if (!snapshot?.ok) {
    return blueprint.verificationChecks.map((c) => ({
      id: `blueprint_${c.id}`,
      label: c.label,
      required: c.required,
      passed: false,
      verifierError: true,
      detail: snapshot?.unavailableReason ?? 'Preview DOM unavailable',
    }))
  }

  const blob = domSnapshotBlob(snapshot)
  const checks = blueprint.verificationChecks.map((c) => verifyBlueprintCheck(c, blob))

  const wantsForm = blueprint.verificationChecks.some((c) => c.kind === 'form')
  const wantsAction = blueprint.verificationChecks.some((c) => c.kind === 'action')
  if (wantsForm || wantsAction) {
    const hasControls = snapshot.buttons.length > 0 || snapshot.inputs.length > 0
    checks.push({
      id: 'blueprint_runtime_controls',
      label: 'Interactive controls in preview',
      required: true,
      passed: hasControls,
      detail: hasControls
        ? `buttons=${snapshot.buttons.length} inputs=${snapshot.inputs.length}`
        : 'No buttons or inputs in preview',
    })
  }

  if (snapshot.visibleText.length > 0 || snapshot.buttons.length > 0) {
    checks.push({
      id: 'blueprint_runtime_rendered',
      label: 'Preview rendered content',
      required: true,
      passed: true,
      detail: `visibleText=${snapshot.visibleText.length} buttons=${snapshot.buttons.length}`,
    })
  } else {
    checks.push({
      id: 'blueprint_runtime_rendered',
      label: 'Preview rendered content',
      required: true,
      passed: false,
      detail: 'Preview empty',
    })
  }

  return checks
}
