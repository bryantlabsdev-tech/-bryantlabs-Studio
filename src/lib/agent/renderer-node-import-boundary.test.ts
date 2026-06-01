import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = join(import.meta.dirname, '../../..')

const RENDERER_ENTRY_GLOBS = [
  'src/main.tsx',
  'src/App.tsx',
  'src/pages',
  'src/components',
  'src/store',
]

const FORBIDDEN_NODE_IMPORTS = [
  /from\s+['"]path['"]/,
  /from\s+['"]node:path['"]/,
  /from\s+['"]fs['"]/,
  /from\s+['"]node:fs['"]/,
  /from\s+['"]fs\/promises['"]/,
  /from\s+['"]node:fs\/promises['"]/,
  /from\s+['"]child_process['"]/,
  /from\s+['"]node:child_process['"]/,
]

const FORBIDDEN_AGENT_IMPORTS = [
  /internal-agent-self-repair(?!-client|-types)/,
  /@\/lib\/agent\/internal-agent-self-repair['"]/,
]

function collectTsFiles(dirOrFile: string): string[] {
  const abs = join(REPO_ROOT, dirOrFile)
  let st
  try {
    st = statSync(abs)
  } catch {
    return []
  }
  if (st.isFile()) return [abs]
  const out: string[] = []
  for (const name of readdirSync(abs)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const child = join(abs, name)
    const childSt = statSync(child)
    if (childSt.isDirectory()) {
      out.push(...collectTsFiles(relative(REPO_ROOT, child)))
    } else if (/\.(tsx?)$/.test(name) && !/\.test\.(tsx?)$/.test(name)) {
      out.push(child)
    }
  }
  return out
}

function rendererSourceFiles(): string[] {
  const files = new Set<string>()
  for (const entry of RENDERER_ENTRY_GLOBS) {
    for (const f of collectTsFiles(entry)) {
      files.add(f)
    }
  }
  return [...files]
}

describe('renderer Node import boundary', () => {
  it('renderer entrypoints do not import Node built-ins or main-only self-repair', () => {
    const violations: string[] = []
    for (const file of rendererSourceFiles()) {
      const rel = relative(REPO_ROOT, file)
      const content = readFileSync(file, 'utf8')
      for (const re of FORBIDDEN_NODE_IMPORTS) {
        if (re.test(content)) {
          violations.push(`${rel}: forbidden Node import (${re})`)
        }
      }
      for (const re of FORBIDDEN_AGENT_IMPORTS) {
        if (re.test(content)) {
          violations.push(`${rel}: forbidden agent self-repair import (${re})`)
        }
      }
    }
    expect(violations).toEqual([])
  })

  it('run-engine uses IPC client for self-repair, not main-only module', () => {
    const runEngine = readFileSync(
      join(REPO_ROOT, 'src/lib/agent/run-engine.ts'),
      'utf8'
    )
    expect(runEngine).toContain('internal-agent-self-repair-client')
    expect(runEngine).not.toMatch(/internal-agent-self-repair['"]/)
  })

  it('main-only self-repair module is not in src/', () => {
    const legacy = join(REPO_ROOT, 'src/lib/agent/internal-agent-self-repair.ts')
    expect(() => statSync(legacy)).toThrow()
  })
})
