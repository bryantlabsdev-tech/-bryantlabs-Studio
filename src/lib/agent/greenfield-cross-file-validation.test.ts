import { describe, expect, it } from 'vitest'
import { buildCanonicalFileContent } from '@/lib/agent/greenfield-canonical-files'
import { buildComponentStub } from '@/lib/agent/greenfield-component-stubs'
import { buildGenerationContract, validateGeneratedFileAgainstContract } from '@/lib/agent/generation-contract'
import {
  validateAuthScreenAgainstAuthLib,
  validateGreenfieldCrossFile,
} from '@/lib/agent/greenfield-cross-file-validation'

const AUTH_LIB = `export function login(username: string): AuthUser {
  return { id: '1', username }
}
`

const PLANNED = [
  'src/types/index.ts',
  'src/lib/api.ts',
  'src/lib/auth.ts',
  'src/lib/csv.ts',
  'src/components/EntryForm.tsx',
  'src/components/ItemTable.tsx',
  'src/components/SummaryPanel.tsx',
  'src/components/DetailPanel.tsx',
  'src/components/AuthScreen.tsx',
  'src/App.tsx',
  'src/index.css',
]

describe('greenfield-cross-file-validation', () => {
  it('rejects AuthScreen calling login with password when auth.ts has one arg', () => {
    const authScreen = `import { login } from '../lib/auth'
export default function AuthScreen() {
  const ok = login(user, pass)
  return null
}
`
    const errors = validateAuthScreenAgainstAuthLib(authScreen, AUTH_LIB)
    expect(errors.some((e) => e.includes('arity'))).toBe(true)
    expect(errors.some((e) => e.includes('AuthUser'))).toBe(true)
  })

  it('wires cross-file validation for AuthScreen path', () => {
    const errors = validateGreenfieldCrossFile(
      'src/components/AuthScreen.tsx',
      `const ok = login('a', 'b')`,
      { 'src/lib/auth.ts': AUTH_LIB }
    )
    expect(errors.length).toBeGreaterThan(0)
  })

  it('accepts onLogin(login(username)) pattern', () => {
    const authScreen = `import { login } from '../lib/auth'
export default function AuthScreen({ onLogin }: { onLogin: (u: AuthUser) => void }) {
  const submit = () => onLogin(login('alice'))
  return null
}`
    const errors = validateAuthScreenAgainstAuthLib(authScreen, AUTH_LIB)
    expect(errors).toEqual([])
  })

  it('accepts canonical AuthScreen stub against canonical auth', () => {
    const objective = 'Build expense tracker'
    const auth = buildCanonicalFileContent('src/lib/auth.ts', {
      objective,
      plannedPaths: PLANNED,
    })!
    const stub = buildComponentStub('src/components/AuthScreen.tsx', PLANNED)!
    const cross = validateAuthScreenAgainstAuthLib(stub, auth)
    expect(cross).toEqual([])
    const contract = buildGenerationContract(objective, { allPaths: PLANNED } as never, PLANNED)
    const related: Record<string, string> = {
      'src/lib/auth.ts': auth,
      'src/components/AuthScreen.tsx': stub,
    }
    const errs = validateGeneratedFileAgainstContract(
      'src/components/AuthScreen.tsx',
      stub,
      contract,
      { relatedFiles: related }
    )
    expect(errs, errs.join('; ')).toEqual([])
  })

  it('does not flag csv.ts for auth login return', () => {
    const objective = 'Build expense tracker'
    const csv = buildCanonicalFileContent('src/lib/csv.ts', {
      objective,
      plannedPaths: PLANNED,
    })!
    const contract = buildGenerationContract(objective, { allPaths: PLANNED } as never, PLANNED)
    const related = { 'src/lib/auth.ts': buildCanonicalFileContent('src/lib/auth.ts', { objective, plannedPaths: PLANNED })! }
    const errs = validateGeneratedFileAgainstContract('src/lib/csv.ts', csv, contract, {
      relatedFiles: related,
    })
    expect(errs.some((e) => e.includes('auth_login_return'))).toBe(false)
  })
})
