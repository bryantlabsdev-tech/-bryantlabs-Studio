import { describe, expect, it } from 'vitest'
import {
  filterPatchesByConstraints,
  isPathAllowedByConstraints,
  parseEditConstraints,
} from '@/lib/agent/edit-constraints'

describe('parseEditConstraints', () => {
  it('detects UI-only and forbids App.tsx', () => {
    const policy = parseEditConstraints('Make a UI only change — do not touch logic', {
      extraPaths: ['src/App.tsx', 'src/index.css', 'src/components/Card.tsx'],
    })
    expect(policy.uiOnly).toBe(true)
    expect(isPathAllowedByConstraints('src/App.tsx', policy).ok).toBe(false)
    expect(isPathAllowedByConstraints('src/index.css', policy).ok).toBe(true)
  })

  it('respects explicit only-edit paths', () => {
    const policy = parseEditConstraints('Only edit src/index.css')
    expect(policy.allowedPaths).toContain('src/index.css')
    expect(isPathAllowedByConstraints('src/App.tsx', policy).ok).toBe(false)
  })

  it('blocks auth paths for do not touch auth', () => {
    const policy = parseEditConstraints('Fix the list bug. Do not touch auth.', {
      extraPaths: ['src/contexts/AuthContext.tsx', 'src/components/List.tsx'],
    })
    expect(policy.kinds).toContain('no_auth')
    expect(isPathAllowedByConstraints('src/contexts/AuthContext.tsx', policy).ok).toBe(
      false
    )
    expect(isPathAllowedByConstraints('src/components/List.tsx', policy).ok).toBe(true)
  })
})

describe('filterPatchesByConstraints', () => {
  it('drops patches outside allowed scope', () => {
    const policy = parseEditConstraints('Only edit src/index.css')
    const { patches, blocked } = filterPatchesByConstraints(
      [
        { path: 'src/index.css', content: '', action: 'update' } as never,
        { path: 'src/App.tsx', content: '', action: 'update' } as never,
      ],
      policy
    )
    expect(patches).toHaveLength(1)
    expect(blocked).toContain('src/App.tsx')
  })
})
