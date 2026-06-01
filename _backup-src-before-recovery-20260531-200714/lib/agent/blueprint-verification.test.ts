import { describe, expect, it } from 'vitest'
import { inferDynamicAppBlueprint } from '@/lib/agent/dynamic-app-blueprint'
import {
  verifyBlueprintInDom,
  verifyBlueprintInSources,
} from '@/lib/agent/blueprint-verification'
import type { PreviewDomSnapshot } from '@/lib/agent/preview-verification/types'

describe('blueprint-verification', () => {
  it('verifies sources include planned files', () => {
    const bp = inferDynamicAppBlueprint('Build a CRM app from scratch with forms and lists')
    const contents: Record<string, string> = {}
    for (const p of bp.allPaths) {
      if (p.endsWith('App.tsx')) {
        contents[p] =
          'export default function App() { return <main className="crm">CRM contacts forms lists</main> }'
      } else if (p.endsWith('index.css')) {
        contents[p] = '.crm { display: flex; flex-direction: column; }\n'
      } else {
        contents[p] = `export function Module() { return <div>crm module</div> }\n`.repeat(5)
      }
    }
    const checks = verifyBlueprintInSources(bp, contents)
    expect(checks.some((c) => c.id === 'blueprint_app_exports' && c.passed)).toBe(true)
    expect(checks.filter((c) => c.required && !c.passed).length).toBe(0)
  })

  it('verifies DOM snapshot buttons and visible text', () => {
    const bp = inferDynamicAppBlueprint('Build a tracker with add button from scratch')
    const snapshot: PreviewDomSnapshot = {
      ok: true,
      visibleText: ['Tracker', 'Add entry'],
      buttons: [{ text: 'Add' }],
      inputs: [{ placeholder: 'Name' }],
      classCounts: { 'app-root': 1 },
    }
    const checks = verifyBlueprintInDom(bp, snapshot)
    expect(checks.some((c) => c.id === 'blueprint_runtime_controls' && c.passed)).toBe(true)
    expect(checks.some((c) => c.id === 'blueprint_runtime_rendered' && c.passed)).toBe(true)
  })
})
