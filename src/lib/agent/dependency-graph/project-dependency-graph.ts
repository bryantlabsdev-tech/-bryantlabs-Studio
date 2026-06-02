/**
 * Project dependency graph.
 *
 * Parses a set of in-memory source files (path -> content) and builds a graph of
 * imports/exports so the planner, repair engine, generation engine, and
 * verification can reason about a project as a connected system rather than as
 * isolated files.
 *
 * Pure + dependency-free: operates on a plain `Record<string,string>` so it is
 * fully unit-testable and never touches disk/Dexie.
 */

export type GraphNodeKind =
  | 'entry'
  | 'component'
  | 'hook'
  | 'service'
  | 'context'
  | 'route'
  | 'lib'
  | 'types'
  | 'style'
  | 'config'
  | 'unknown'

export interface ImportClause {
  /** Raw module specifier, e.g. './UserService' or 'react'. */
  specifier: string
  /** Default import binding name, when present. */
  defaultName: string | null
  /** Namespace import binding (import * as X). */
  namespaceName: string | null
  /** Named bindings (local names, after `as`). */
  named: string[]
  /** Whether this is a type-only import. */
  typeOnly: boolean
}

export interface DependencyEdge {
  /** Importer file path. */
  from: string
  /** Resolved target file path, or null when unresolved/external. */
  to: string | null
  specifier: string
  /** Bare module (e.g. 'react', '@scope/pkg') — not a project-local file. */
  external: boolean
  resolved: boolean
  clause: ImportClause
}

export interface GraphNode {
  path: string
  kind: GraphNodeKind
  /** Exported binding names (includes 'default' when a default export exists). */
  exports: string[]
  hasDefaultExport: boolean
  /** Outgoing import edges. */
  imports: DependencyEdge[]
}

export interface MissingDependency {
  /** File that imports the missing module. */
  importer: string
  specifier: string
  /** Project-local path we attempted to resolve to (best guess), or null. */
  suggestedPath: string | null
  /** Named bindings the importer expects from the module. */
  importedNames: string[]
  importsDefault: boolean
  typeOnly: boolean
}

export interface ProjectDependencyGraph {
  nodes: Map<string, GraphNode>
  edges: DependencyEdge[]
  /** Unresolved project-local imports (excludes external packages). */
  missing: MissingDependency[]
  /** External (bare) module specifiers referenced anywhere. */
  externals: Set<string>
}

const SOURCE_EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs']
const STYLE_EXTENSIONS = ['.css', '.scss', '.sass', '.less']

function isSourcePath(path: string): boolean {
  return SOURCE_EXTENSIONS.some((e) => path.endsWith(e))
}

function isStylePath(path: string): boolean {
  return STYLE_EXTENSIONS.some((e) => path.endsWith(e))
}

/** Normalize a `./a/../b` style path into a clean POSIX path. */
function normalizeJoin(baseDir: string, rel: string): string {
  const parts = (baseDir ? baseDir.split('/') : []).concat(rel.split('/'))
  const out: string[] = []
  for (const part of parts) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      out.pop()
      continue
    }
    out.push(part)
  }
  return out.join('/')
}

function dirOf(path: string): string {
  const idx = path.lastIndexOf('/')
  return idx < 0 ? '' : path.slice(0, idx)
}

/**
 * Resolve an import specifier to a project-local path.
 * Handles `@/` alias (-> `src/`), relative paths, extension inference, and
 * `/index` resolution. Returns null for bare/external modules.
 */
export function resolveImportPath(
  fromPath: string,
  specifier: string,
  knownPaths: Set<string>
): string | null {
  let target: string
  if (specifier.startsWith('@/')) {
    target = `src/${specifier.slice(2)}`
  } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    target = normalizeJoin(dirOf(fromPath), specifier)
  } else if (specifier.startsWith('/')) {
    target = specifier.replace(/^\/+/, '')
  } else {
    // Bare module specifier (react, lodash, @scope/pkg) — external.
    return null
  }

  if (!target) return null

  // Exact hit (already has extension).
  if (knownPaths.has(target)) return target

  // Try appending source/style extensions.
  for (const ext of [...SOURCE_EXTENSIONS, ...STYLE_EXTENSIONS]) {
    if (knownPaths.has(target + ext)) return target + ext
  }
  // Try index files in a directory.
  for (const ext of SOURCE_EXTENSIONS) {
    if (knownPaths.has(`${target}/index${ext}`)) return `${target}/index${ext}`
  }
  return null
}

/**
 * Best-guess project-local path for an *unresolved* specifier, so the repair
 * engine knows where to create the missing file. Defaults to `.tsx` for
 * PascalCase last segment (component), else `.ts`.
 */
export function suggestPathForSpecifier(
  fromPath: string,
  specifier: string
): string | null {
  let target: string
  if (specifier.startsWith('@/')) target = `src/${specifier.slice(2)}`
  else if (specifier.startsWith('./') || specifier.startsWith('../'))
    target = normalizeJoin(dirOf(fromPath), specifier)
  else if (specifier.startsWith('/')) target = specifier.replace(/^\/+/, '')
  else return null

  if (!target) return null
  if (SOURCE_EXTENSIONS.some((e) => target.endsWith(e))) return target
  if (STYLE_EXTENSIONS.some((e) => target.endsWith(e))) return target

  const last = target.split('/').pop() ?? ''
  // Directory intent wins: anything under a UI folder is a .tsx component/route.
  if (/(^|\/)(components?|screens?|pages?|routes?|views?)(\/|$)/.test(target))
    return target + '.tsx'
  // Service/lib-like names are plain TypeScript modules even when PascalCase.
  if (
    /(Service|Client|Api|Repository|Store|Provider|Util|Utils|Helper|Manager|Config|Constants|Schema|Types?|Model)$/.test(
      last
    )
  )
    return target + '.ts'
  // Otherwise PascalCase implies a React component.
  return target + (/^[A-Z]/.test(last) ? '.tsx' : '.ts')
}

const IMPORT_STMT_RE =
  /import\s+(type\s+)?([^'"]*?)\s*from\s*['"]([^'"]+)['"]|import\s+(type\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g

function parseImportClause(
  typeOnly: boolean,
  bindings: string,
  specifier: string
): ImportClause {
  const clause: ImportClause = {
    specifier,
    defaultName: null,
    namespaceName: null,
    named: [],
    typeOnly,
  }
  const text = (bindings ?? '').trim()
  if (!text) return clause

  // Named block { ... }
  const namedMatch = text.match(/\{([^}]*)\}/)
  if (namedMatch) {
    const inner = namedMatch[1]
    for (const raw of inner.split(',')) {
      const part = raw.trim().replace(/^type\s+/, '')
      if (!part) continue
      const local = part.split(/\s+as\s+/).pop()!.trim()
      if (local && /^[A-Za-z_$]/.test(local)) clause.named.push(local)
    }
  }

  // Namespace: * as NS
  const nsMatch = text.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/)
  if (nsMatch) clause.namespaceName = nsMatch[1]

  // Default: leading identifier before a comma or the named block.
  const head = text.replace(/\{[^}]*\}/, '').replace(/\*\s+as\s+[\w$]+/, '')
  const defaultMatch = head.split(',').map((s) => s.trim()).find(Boolean)
  if (defaultMatch && /^[A-Za-z_$][\w$]*$/.test(defaultMatch)) {
    clause.defaultName = defaultMatch
  }
  return clause
}

/** Extract every import clause from a source file. */
export function extractImportClauses(content: string): ImportClause[] {
  const clauses: ImportClause[] = []
  let m: RegExpExecArray | null
  IMPORT_STMT_RE.lastIndex = 0
  while ((m = IMPORT_STMT_RE.exec(content)) !== null) {
    if (m[3] !== undefined) {
      clauses.push(parseImportClause(Boolean(m[1]), m[2] ?? '', m[3]))
    } else if (m[5] !== undefined) {
      // Side-effect import: import './x.css'
      clauses.push(parseImportClause(Boolean(m[4]), '', m[5]))
    } else if (m[6] !== undefined) {
      // Dynamic import('./x')
      clauses.push(parseImportClause(false, '', m[6]))
    }
  }
  return clauses
}

const EXPORT_FN_RE = /export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g
const EXPORT_CONST_RE =
  /export\s+(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/g
const EXPORT_NAMED_RE = /export\s+\{([^}]+)\}/g
const EXPORT_TYPE_RE = /export\s+(?:type|interface|enum)\s+([A-Za-z_$][\w$]*)/g

/** Extract exported binding names (adds 'default' when a default export exists). */
export function extractExportNames(content: string): {
  names: string[]
  hasDefault: boolean
} {
  const names = new Set<string>()
  let m: RegExpExecArray | null
  for (const re of [EXPORT_FN_RE, EXPORT_CONST_RE, EXPORT_TYPE_RE]) {
    re.lastIndex = 0
    while ((m = re.exec(content)) !== null) names.add(m[1])
  }
  EXPORT_NAMED_RE.lastIndex = 0
  while ((m = EXPORT_NAMED_RE.exec(content)) !== null) {
    for (const raw of m[1].split(',')) {
      const exported = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()!.trim()
      if (exported && /^[A-Za-z_$]/.test(exported)) names.add(exported)
    }
  }
  const hasDefault = /export\s+default\b/.test(content)
  if (hasDefault) names.add('default')
  return { names: [...names], hasDefault }
}

export function classifyNode(path: string, content: string): GraphNodeKind {
  const p = path.toLowerCase()
  if (/(^|\/)(src\/)?(main|index|app)\.(t|j)sx?$/.test(p) && !/components?\//.test(p)) {
    if (/(^|\/)app\.(t|j)sx?$/.test(p) || /(^|\/)main\.(t|j)sx?$/.test(p)) return 'entry'
  }
  if (isStylePath(p)) return 'style'
  if (/package\.json|tsconfig|vite\.config|next\.config|\.config\.(t|j)s$/.test(p))
    return 'config'
  if (/\/contexts?\//.test(p) || /context\.(t|j)sx?$/.test(p) || /createcontext\s*\(/i.test(content))
    return 'context'
  if (/\/hooks?\//.test(p) || /(^|\/)use[A-Z]/.test(path.split('/').pop() ?? '') || /\bfunction\s+use[A-Z]/.test(content))
    return 'hook'
  if (/\/services?\//.test(p) || /service\.(t|j)s$/.test(p) || /\/api\//.test(p))
    return 'service'
  if (/\/routes?\//.test(p) || /\/pages?\//.test(p) || /\/screens?\//.test(p))
    return 'route'
  if (/\/types?\//.test(p) || /\.d\.ts$/.test(p) || /types\.(t|j)s$/.test(p))
    return 'types'
  if (/\/components?\//.test(p)) return 'component'
  if (/\/lib\//.test(p) || /\/utils?\//.test(p)) return 'lib'
  if (/export\s+default\s+function\s+[A-Z]/.test(content) || /export\s+function\s+[A-Z]/.test(content))
    return 'component'
  return 'unknown'
}

/** Build the dependency graph from an in-memory file map. */
export function buildProjectDependencyGraph(
  files: Record<string, string>
): ProjectDependencyGraph {
  const knownPaths = new Set(Object.keys(files))
  const nodes = new Map<string, GraphNode>()
  const edges: DependencyEdge[] = []
  const missing: MissingDependency[] = []
  const externals = new Set<string>()

  for (const [path, content] of Object.entries(files)) {
    if (!isSourcePath(path)) {
      nodes.set(path, {
        path,
        kind: classifyNode(path, content ?? ''),
        exports: [],
        hasDefaultExport: false,
        imports: [],
      })
      continue
    }
    const clauses = extractImportClauses(content ?? '')
    const { names, hasDefault } = extractExportNames(content ?? '')
    const nodeImports: DependencyEdge[] = []

    for (const clause of clauses) {
      const resolved = resolveImportPath(path, clause.specifier, knownPaths)
      const isExternal =
        !clause.specifier.startsWith('.') &&
        !clause.specifier.startsWith('/') &&
        !clause.specifier.startsWith('@/')
      const edge: DependencyEdge = {
        from: path,
        to: resolved,
        specifier: clause.specifier,
        external: isExternal,
        resolved: resolved != null,
        clause,
      }
      nodeImports.push(edge)
      edges.push(edge)

      if (isExternal) {
        externals.add(clause.specifier)
      } else if (!resolved && !isStylePath(clause.specifier)) {
        missing.push({
          importer: path,
          specifier: clause.specifier,
          suggestedPath: suggestPathForSpecifier(path, clause.specifier),
          importedNames: clause.named,
          importsDefault: clause.defaultName != null,
          typeOnly: clause.typeOnly,
        })
      } else if (!resolved && isStylePath(clause.specifier)) {
        missing.push({
          importer: path,
          specifier: clause.specifier,
          suggestedPath: suggestPathForSpecifier(path, clause.specifier),
          importedNames: [],
          importsDefault: false,
          typeOnly: false,
        })
      }
    }

    nodes.set(path, {
      path,
      kind: classifyNode(path, content ?? ''),
      exports: names,
      hasDefaultExport: hasDefault,
      imports: nodeImports,
    })
  }

  return { nodes, edges, missing, externals }
}

/** Files that import `path` (incoming edges). */
export function getDependents(
  graph: ProjectDependencyGraph,
  path: string
): string[] {
  const out = new Set<string>()
  for (const e of graph.edges) {
    if (e.to === path) out.add(e.from)
  }
  return [...out]
}

/** Resolved project-local files that `path` imports (outgoing edges). */
export function getDependencies(
  graph: ProjectDependencyGraph,
  path: string
): string[] {
  const node = graph.nodes.get(path)
  if (!node) return []
  const out = new Set<string>()
  for (const e of node.imports) {
    if (e.to) out.add(e.to)
  }
  return [...out]
}

/**
 * Topological order (dependencies before dependents). Cycles are detected and
 * returned separately; nodes in cycles are still emitted (best effort) so callers
 * never lose files.
 */
export function topologicalOrder(graph: ProjectDependencyGraph): {
  order: string[]
  cycles: string[][]
} {
  const order: string[] = []
  const cycles: string[][] = []
  const visited = new Set<string>()
  const onStack = new Set<string>()
  const stack: string[] = []

  const visit = (path: string) => {
    if (visited.has(path)) return
    if (onStack.has(path)) {
      const idx = stack.indexOf(path)
      if (idx >= 0) cycles.push(stack.slice(idx))
      return
    }
    onStack.add(path)
    stack.push(path)
    for (const dep of getDependencies(graph, path)) {
      if (graph.nodes.has(dep)) visit(dep)
    }
    stack.pop()
    onStack.delete(path)
    visited.add(path)
    order.push(path)
  }

  for (const path of graph.nodes.keys()) visit(path)
  return { order, cycles }
}

/** Project-local imports that don't resolve to a known file. */
export function findMissingDependencies(
  graph: ProjectDependencyGraph
): MissingDependency[] {
  return graph.missing
}

/** Compact summary for prompts / logs. */
export function formatDependencyGraphSummary(
  graph: ProjectDependencyGraph
): string {
  const byKind = new Map<GraphNodeKind, number>()
  for (const n of graph.nodes.values()) {
    byKind.set(n.kind, (byKind.get(n.kind) ?? 0) + 1)
  }
  const kinds = [...byKind.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, c]) => `${k}=${c}`)
    .join(' ')
  return `graph nodes=${graph.nodes.size} edges=${graph.edges.length} missing=${graph.missing.length} externals=${graph.externals.size} | ${kinds}`
}
