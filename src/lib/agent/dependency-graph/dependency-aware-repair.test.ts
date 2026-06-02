import { describe, expect, it } from 'vitest'
import {
  buildStubModule,
  planDependencyAwareRepair,
} from '@/lib/agent/dependency-graph/dependency-aware-repair'
import { buildProjectDependencyGraph } from '@/lib/agent/dependency-graph/project-dependency-graph'
import type { StructuredDiagnostic } from '@/types/agent-run'

function diag(partial: Partial<StructuredDiagnostic>): StructuredDiagnostic {
  return {
    id: Math.random().toString(36),
    severity: 'error',
    message: '',
    source: 'build',
    raw: '',
    ...partial,
  }
}

describe('buildStubModule', () => {
  it('creates a compile-safe default component stub for .tsx', () => {
    const stub = buildStubModule({
      path: 'src/components/UserCard.tsx',
      expectedExports: [],
      expectsDefault: true,
    })
    expect(stub).toMatch(/export default function UserCard/)
    expect(stub).toContain('return null')
  })

  it('creates named export stubs for a service module', () => {
    const stub = buildStubModule({
      path: 'src/lib/UserService.ts',
      expectedExports: ['getUser', 'UserService'],
      expectsDefault: false,
    })
    expect(stub).toMatch(/export const getUser: any/)
    expect(stub).toMatch(/export const UserService: any/)
  })

  it('never emits an empty module', () => {
    const stub = buildStubModule({
      path: 'src/lib/empty.ts',
      expectedExports: [],
      expectsDefault: false,
    })
    expect(stub).toContain('export {}')
  })
})

describe('planDependencyAwareRepair — missing dependency', () => {
  it('plans creation of a missing imported module with expected exports (Phase A example)', () => {
    // UserDashboard imports UserService which is missing.
    const files = {
      'src/components/UserDashboard.tsx': `import { UserService } from '@/services/UserService'
export default function UserDashboard() {
  return null
}`,
    }
    const graph = buildProjectDependencyGraph(files)
    const plan = planDependencyAwareRepair({ graph, diagnostics: [], files })

    const create = plan.actions.find((a) => a.kind === 'create_file')
    expect(create).toBeDefined()
    expect(create!.path).toBe('src/services/UserService.ts')
    expect(create!.expectedExports).toContain('UserService')
    expect(create!.stub).toMatch(/export const UserService: any/)
    expect(plan.createdPaths).toContain('src/services/UserService.ts')
  })

  it('also picks up TS2307 diagnostics the static graph misses', () => {
    const files = {
      'src/App.tsx': `// file failed to parse, graph saw no imports`,
    }
    const diagnostics = [
      diag({
        file: 'src/App.tsx',
        tsCode: 'TS2307',
        message: `Cannot find module './lib/api' or its corresponding type declarations.`,
      }),
    ]
    const plan = planDependencyAwareRepair({ diagnostics, files })
    expect(plan.createdPaths).toContain('src/lib/api.ts')
  })

  it('orders create_file before fix_file', () => {
    const files = {
      'src/App.tsx': `import { svc } from './svc'\nexport default function App() { const x: string = 1; return null }`,
    }
    const diagnostics = [
      diag({ file: 'src/App.tsx', tsCode: 'TS2322', message: `Type 'number' is not assignable to type 'string'.` }),
    ]
    const graph = buildProjectDependencyGraph(files)
    const plan = planDependencyAwareRepair({ graph, diagnostics, files })
    const kinds = plan.actions.map((a) => a.kind)
    expect(kinds.indexOf('create_file')).toBeLessThan(kinds.indexOf('fix_file'))
    expect(plan.fixPaths).toContain('src/App.tsx')
  })
})
