import { describe, expect, it } from 'vitest'
import { buildGenericReactScaffold } from '@/lib/agent/full-regeneration/generic-scaffold'

describe('generic scaffold', () => {
  it('does not inject calculator/counter controls for generic prompts', () => {
    const content = buildGenericReactScaffold({
      path: 'src/App.tsx',
      objective: 'Build a dashboard with count metrics and reset filters button',
    })
    expect(content.toLowerCase()).not.toContain('keypad')
    expect(content.toLowerCase()).not.toContain('increment')
    expect(content.toLowerCase()).not.toContain('decrement')
  })
})
