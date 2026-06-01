import { readProjectFile } from '@/lib/ide/files'
import { getRelatedPaths, getRepoGraph } from '@/lib/repo/graph'
import { searchRepoIndex } from '@/lib/repo/search'
import { analyzeReactFile } from '@/lib/agent/jsx-edit-strategy'
import type { RepoIntelligenceSnapshot } from '@/types/repo-intelligence'
import { getRepoIntelligence } from '@/lib/agent/repo-intelligence/index-cache'
import {
  getRelatedSymbols,
  getSymbolGraph,
  getSymbolsForFile,
} from '@/lib/semantic/symbolGraph'

function norm(path: string): string {
  return path.replace(/\\/g, '/')
}

function relatedCssPaths(path: string, intel: RepoIntelligenceSnapshot | null): string[] {
  const base = path.replace(/\.(tsx|jsx|ts|js)$/, '')
  const candidates = [
    `${base}.module.css`,
    `${base}.css`,
    `${base}.scss`,
    `${base}.module.scss`,
  ]
  if (!intel) return candidates
  return candidates.filter((c) => intel.files[c] != null || intel.files[norm(c)] != null)
}

export interface SemanticEditContext {
  promptBlock: string
  relatedPaths: string[]
  symbols: string[]
  why: string
  reactReturnLines?: string
  importBlock?: string
}

export async function gatherSemanticEditContext(opts: {
  projectId: string
  path: string
  objective?: string
  query?: string
  intel?: RepoIntelligenceSnapshot | null
}): Promise<SemanticEditContext> {
  const { projectId, path, objective, query } = opts
  const n = norm(path)
  const intel = opts.intel ?? (await getRepoIntelligence(projectId))
  const fileIntel = intel?.files[n]

  const relatedPaths: string[] = []
  const symbols: string[] = []
  const whyParts: string[] = []

  if (fileIntel) {
    whyParts.push(`role=${fileIntel.role}`)
    if (fileIntel.components.length) {
      whyParts.push(`components: ${fileIntel.components.slice(0, 4).join(', ')}`)
    }
    if (fileIntel.imports.length) {
      relatedPaths.push(...fileIntel.imports.slice(0, 6))
      whyParts.push(`${fileIntel.imports.length} import(s)`)
    }
    if (fileIntel.importedBy.length) {
      relatedPaths.push(...fileIntel.importedBy.slice(0, 4))
      whyParts.push(`used by ${fileIntel.importedBy.slice(0, 2).join(', ')}`)
    }
    if (fileIntel.failCount > 0) {
      whyParts.push(`recent failures: ${fileIntel.failCount}`)
    }
    if (fileIntel.editCount > 2) {
      whyParts.push('frequently edited')
    }
  }

  if (intel?.failingPaths.includes(n)) {
    whyParts.push('on failing-files list')
  }

  const symGraph = await getSymbolGraph(projectId)
  if (symGraph) {
    const inFile = getSymbolsForFile(symGraph, n).slice(0, 12)
    for (const s of inFile) {
      symbols.push(`${s.kind}:${s.name}`)
    }
    const related = getRelatedSymbols(symGraph, n, 8)
    for (const s of related) {
      if (norm(s.file) === n) continue
      symbols.push(`${s.name}@${s.file}`)
      relatedPaths.push(norm(s.file))
    }
    const q = query ?? fileIntel?.components[0]
    if (q) {
      const nameHits = symGraph.symbols
        .filter((s) => s.name.toLowerCase().includes(q.toLowerCase()) && norm(s.file) !== n)
        .slice(0, 4)
      for (const h of nameHits) {
        symbols.push(`${h.name}@${h.file}`)
        relatedPaths.push(norm(h.file))
      }
    }
  }

  const graph = intel?.graphBuiltAt ? await getRepoGraph(projectId) : null
  if (graph) {
    const traced = getRelatedPaths(graph, [n], 1, 10)
    for (const p of traced) {
      if (p !== n && !relatedPaths.includes(p)) relatedPaths.push(p)
    }
  }

  for (const css of relatedCssPaths(n, intel)) {
    if (!relatedPaths.includes(css)) relatedPaths.push(css)
  }

  const searchQ =
    query ??
    objective?.split(/\s+/).filter((w) => w.length > 3).slice(0, 4).join(' ') ??
    ''
  if (searchQ.trim()) {
    const hits = await searchRepoIndex(projectId, searchQ, 5)
    for (const h of hits) {
      const p = norm(h.path)
      if (p !== n && !relatedPaths.includes(p)) relatedPaths.push(p)
    }
  }

  const read = await readProjectFile(projectId, path)
  let importBlock: string | undefined
  let reactReturnLines: string | undefined
  if (read.ok && read.content) {
    const lines = read.content.split('\n')
    const imports = lines.filter((l) => /^\s*import\s+/.test(l)).slice(0, 12)
    if (imports.length) importBlock = imports.join('\n')

    const react = analyzeReactFile(path, read.content)
    if (react.isReactFile && react.returnBlockStart) {
      const start = (react.returnBlockStart ?? 1) - 1
      const end = Math.min(lines.length, (react.returnBlockEnd ?? start + 12))
      reactReturnLines = lines
        .slice(start, end)
        .map((text, i) => `${start + i + 1}| ${text}`)
        .join('\n')
        .slice(0, 1200)
    }
  }

  const uniqueRelated = [...new Set(relatedPaths.map(norm))].slice(0, 14)
  const promptParts: string[] = [
    `REPO CONTEXT for ${path}:`,
    `- ${whyParts.join(' · ') || 'indexed file'}`,
  ]
  if (symbols.length) {
    promptParts.push(`- Symbols: ${symbols.slice(0, 10).join(', ')}`)
  }
  if (uniqueRelated.length) {
    promptParts.push(`- Related: ${uniqueRelated.join(', ')}`)
  }
  if (importBlock) {
    promptParts.push('', 'Imports:', importBlock)
  }
  if (reactReturnLines) {
    promptParts.push('', 'return() preview:', reactReturnLines)
  }

  const why =
    whyParts.length > 0
      ? `Selected ${path.split('/').pop()} — ${whyParts.join('; ')}`
      : `Selected ${path} from repo index`

  return {
    promptBlock: promptParts.join('\n'),
    relatedPaths: uniqueRelated,
    symbols,
    why,
    reactReturnLines,
    importBlock,
  }
}
