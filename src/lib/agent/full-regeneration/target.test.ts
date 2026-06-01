import { describe, expect, it } from 'vitest'
import { resolveRegenerationTarget } from '@/lib/agent/full-regeneration/target'

describe('resolveRegenerationTarget', () => {
  it('routes any css file to css regeneration target', () => {
    expect(resolveRegenerationTarget('src/index.css')).toBe('css')
    expect(resolveRegenerationTarget('src/styles/global.css')).toBe('css')
  })

  it('routes jsx and tsx files to app target', () => {
    expect(resolveRegenerationTarget('src/App.tsx')).toBe('app')
    expect(resolveRegenerationTarget('src/components/Card.jsx')).toBe('app')
  })

  it('keeps non-react files as other', () => {
    expect(resolveRegenerationTarget('src/main.ts')).toBe('other')
    expect(resolveRegenerationTarget('README.md')).toBe('other')
  })
})
