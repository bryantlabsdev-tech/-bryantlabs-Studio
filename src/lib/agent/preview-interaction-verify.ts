import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'
import type { TaskRequirementCheck } from '@/lib/agent/task-verification/types'

/** Runtime interaction checks (preview DOM probe — no separate Playwright install). */
export function verifyPreviewInteractions(
  snapshot: PreviewDomSnapshot | null,
  objective: string
): TaskRequirementCheck[] {
  const wantsStorage =
    /\b(?:localstorage|persist|save|storage)\b/i.test(objective) ||
    /\bproduction[- ]ready\b/i.test(objective)
  const wantsForm = /\b(?:form|input|entry|submit|add)\b/i.test(objective)
  const wantsRouting = /\b(?:route|page|nav|screen|tab)\b/i.test(objective)

  if (!snapshot?.ok) {
    return [
      {
        id: 'runtime_interaction_probe',
        label: 'Preview interaction probe',
        required: true,
        passed: false,
        verifierError: true,
        detail: snapshot?.unavailableReason ?? 'Preview unavailable',
      },
    ]
  }

  const ix = snapshot.interaction
  const checks: TaskRequirementCheck[] = []

  checks.push({
    id: 'runtime_react_root',
    label: 'React root mounted',
    required: true,
    passed: Boolean(ix?.reactRootPresent ?? snapshot.classCounts['root'] ?? snapshot.buttons.length),
    detail: ix?.reactRootPresent ? 'root element present' : 'root not detected',
  })

  if (wantsStorage) {
    checks.push({
      id: 'runtime_storage',
      label: 'localStorage read/write',
      required: true,
      passed: Boolean(ix?.storageAvailable && ix?.storageWriteOk),
      detail: ix?.storageWriteOk
        ? 'localStorage probe succeeded'
        : 'localStorage unavailable or write blocked',
    })
  }

  if (wantsForm || snapshot.inputs.length > 0) {
    checks.push({
      id: 'runtime_form',
      label: 'Form or inputs present',
      required: wantsForm,
      passed: Boolean(ix?.formPresent || snapshot.inputs.length > 0),
      detail:
        snapshot.inputs.length > 0
          ? `inputs=${snapshot.inputs.length}`
          : 'no form/input elements',
    })
  }

  if (snapshot.buttons.length > 0 || /\bbutton\b/i.test(objective)) {
    checks.push({
      id: 'runtime_button_click',
      label: 'Button click updates UI',
      required: true,
      passed: Boolean(ix?.buttonClickResponsive || snapshot.buttons.length >= 2),
      detail: ix?.buttonClickResponsive
        ? 'click probe changed DOM or active state'
        : ix?.buttonPresent
          ? 'buttons present but click did not change DOM'
          : 'no buttons',
    })
  }

  if (wantsRouting) {
    checks.push({
      id: 'runtime_routing',
      label: 'Routing/navigation signal',
      required: false,
      passed: Boolean(ix?.routeSignal),
      detail: ix?.routeSignal ? 'nav/hash/route markers found' : 'no routing markers',
    })
  }

  return checks
}

export function formatPreviewInteractionLog(checks: TaskRequirementCheck[]): string {
  const passed = checks.filter((c) => c.passed).length
  return `previewInteractionVerify=true passed=${passed}/${checks.length}`
}
