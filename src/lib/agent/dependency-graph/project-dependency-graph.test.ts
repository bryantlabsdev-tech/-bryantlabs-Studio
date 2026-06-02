import { describe, expect, it } from 'vitest'
import {
  buildProjectDependencyGraph,
  extractExportNames,
  extractImportClauses,
  findMissingDependencies,
  getDependencies,
  getDependents,
  resolveImportPath,
  suggestPathForSpecifier,
  topologicalOrder,
} from '@/lib/agent/dependency-graph/project-dependency-graph'

describe('extractImportClauses', () => {
  it('parses default, named, namespace, type-only and side-effect imports', () => {
    const src = `
import React from 'react'
import { useState, useEffect as fx } from 'react'
import Service, { helper } from './lib/Service'
import * as utils from '@/lib/utils'
import type { User } from './types'
import './index.css'
`
    const clauses = extractImportClauses(src)
    const byspec = (s: string) => clauses.find((c) => c.specifier === s)!

    expect(byspec('react') !== undefined).toBe(true)
    expect(byspec('./lib/Service').defaultName).toBe('Service')
    expect(byspec('./lib/Service').named).toContain('helper')
    expect(byspec('@/lib/utils').namespaceName).toBe('utils')
    expect(byspec('./types').typeOnly).toBe(true)
    expect(byspec('./types').named).toContain('User')
    expect(byspec('./index.css')).toBeDefined()
  })

  it('handles aliased named imports (A as B)', () => {
    const clauses = extractImportClauses(`import { foo as bar } from './x'`)
    expect(clauses[0].named).toEqual(['bar'])
  })
})

describe('extractExportNames', () => {
  it('captures function, const, type and default exports', () => {
    const src = `
export function UserCard() {}
export const formatName = () => {}
export type UserDto = { id: string }
export default function App() {}
`
    const { names, hasDefault } = extractExportNames(src)
    expect(names).toContain('UserCard')
    expect(names).toContain('formatName')
    expect(names).toContain('UserDto')
    expect(hasDefault).toBe(true)
    expect(names).toContain('default')
  })

  it('captures re-exported named blocks', () => {
    const { names } = extractExportNames(`export { A, B as C } from './x'`)
    expect(names).toContain('A')
    expect(names).toContain('C')
  })
})

describe('resolveImportPath', () => {
  const known = new Set([
    'src/App.tsx',
    'src/lib/UserService.ts',
    'src/components/Card/index.tsx',
    'src/index.css',
  ])

  it('resolves @/ alias to src/', () => {
    expect(resolveImportPath('src/App.tsx', '@/lib/UserService', known)).toBe(
      'src/lib/UserService.ts'
    )
  })

  it('resolves relative paths with extension inference', () => {
    expect(resolveImportPath('src/App.tsx', './lib/UserService', known)).toBe(
      'src/lib/UserService.ts'
    )
  })

  it('resolves directory index files', () => {
    expect(resolveImportPath('src/App.tsx', './components/Card', known)).toBe(
      'src/components/Card/index.tsx'
    )
  })

  it('returns null for external bare modules', () => {
    expect(resolveImportPath('src/App.tsx', 'react', known)).toBeNull()
  })
})

describe('buildProjectDependencyGraph', () => {
  it('builds nodes/edges and detects a missing dependency', () => {
    const files = {
      'src/App.tsx': `import UserService from './lib/UserService'\nexport default function App() { return null }`,
      // UserService.ts intentionally missing
      'src/index.css': `body{}`,
    }
    const graph = buildProjectDependencyGraph(files)

    expect(graph.nodes.has('src/App.tsx')).toBe(true)
    expect(graph.externals.size).toBe(0)
    const missing = findMissingDependencies(graph)
    expect(missing).toHaveLength(1)
    expect(missing[0].specifier).toBe('./lib/UserService')
    expect(missing[0].importsDefault).toBe(true)
    expect(missing[0].suggestedPath).toBe('src/lib/UserService.ts')
  })

  it('tracks dependents and dependencies once the dep exists', () => {
    const files = {
      'src/App.tsx': `import { UserService } from './lib/UserService'\nexport default function App() { return null }`,
      'src/lib/UserService.ts': `export const UserService = {}`,
    }
    const graph = buildProjectDependencyGraph(files)
    expect(findMissingDependencies(graph)).toHaveLength(0)
    expect(getDependencies(graph, 'src/App.tsx')).toContain('src/lib/UserService.ts')
    expect(getDependents(graph, 'src/lib/UserService.ts')).toContain('src/App.tsx')
  })

  it('marks react/external imports as external, not missing', () => {
    const files = {
      'src/App.tsx': `import React from 'react'\nexport default function App(){return null}`,
    }
    const graph = buildProjectDependencyGraph(files)
    expect(graph.externals.has('react')).toBe(true)
    expect(findMissingDependencies(graph)).toHaveLength(0)
  })
})

describe('topologicalOrder', () => {
  it('orders dependencies before dependents', () => {
    const files = {
      'src/App.tsx': `import { svc } from './svc'\nexport default function App(){return null}`,
      'src/svc.ts': `import { util } from './util'\nexport const svc = util`,
      'src/util.ts': `export const util = 1`,
    }
    const graph = buildProjectDependencyGraph(files)
    const { order, cycles } = topologicalOrder(graph)
    expect(cycles).toHaveLength(0)
    expect(order.indexOf('src/util.ts')).toBeLessThan(order.indexOf('src/svc.ts'))
    expect(order.indexOf('src/svc.ts')).toBeLessThan(order.indexOf('src/App.tsx'))
  })

  it('detects cycles without dropping nodes', () => {
    const files = {
      'src/a.ts': `import { b } from './b'\nexport const a = b`,
      'src/b.ts': `import { a } from './a'\nexport const b = a`,
    }
    const graph = buildProjectDependencyGraph(files)
    const { order, cycles } = topologicalOrder(graph)
    expect(order).toContain('src/a.ts')
    expect(order).toContain('src/b.ts')
    expect(cycles.length).toBeGreaterThan(0)
  })
})

describe('suggestPathForSpecifier', () => {
  it('suggests .tsx for PascalCase (component) and .ts otherwise', () => {
    expect(suggestPathForSpecifier('src/App.tsx', './components/UserCard')).toBe(
      'src/components/UserCard.tsx'
    )
    expect(suggestPathForSpecifier('src/App.tsx', './lib/format')).toBe(
      'src/lib/format.ts'
    )
  })
})
