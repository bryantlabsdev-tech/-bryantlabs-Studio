import { describe, expect, it } from 'vitest'
import {
  isPathInRunCreated,
  isRunCreatedPlaceholderContent,
  registerRunCreatedPath,
  syncRunCreatedFiles,
} from '@/lib/agent/run-created-files'

const STUB = `export default function NumberButton() {
  return <button>Test Button</button>
}
`

describe('isPathInRunCreated', () => {
  it('matches paths from array when set is empty', () => {
    expect(
      isPathInRunCreated('src/components/NumberButton.tsx', undefined, [
        'src/components/NumberButton.tsx',
      ])
    ).toBe(true)
  })
})

describe('syncRunCreatedFiles', () => {
  it('seeds set from engine paths', () => {
    const set = new Set<string>()
    syncRunCreatedFiles(set, ['src/components/NumberButton.tsx'])
    expect(isPathInRunCreated('src/components/NumberButton.tsx', set)).toBe(true)
  })
})

describe('registerRunCreatedPath', () => {
  it('marks placeholder content without plan paths', () => {
    const set = new Set<string>()
    registerRunCreatedPath('src/components/NumberButton.tsx', {
      runCreatedFiles: set,
      beforeContent: STUB,
    })
    expect(set.has('src/components/NumberButton.tsx')).toBe(true)
    expect(isRunCreatedPlaceholderContent(STUB)).toBe(true)
  })
})
