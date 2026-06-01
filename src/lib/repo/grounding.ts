import type { RepoGraphSnapshot, RepoGraphNode } from '@/types/repo'
import { db } from '@/db/database'
import { tokenizeQuery } from '@/lib/repo/search'

export type ConfidenceLabel = 'CONFIRMED' | 'LIKELY_INFERRED' | 'NOT_FOUND'

/** Technologies often hallucinated — must appear in indexed source to claim */
export const TECH_EVIDENCE_CHECKS: {
  id: string
  label: string
  patterns: RegExp[]
}[] = [
  { id: 'mongodb', label: 'MongoDB / Mongoose', patterns: [/mongodb/i, /mongoose/i] },
  { id: 'axios', label: 'Axios', patterns: [/\baxios\b/i, /from\s+['"]axios['"]/] },
  { id: 'express', label: 'Express HTTP server', patterns: [/\bexpress\b/i, /from\s+['"]express['"]/] },
  { id: 'fastify', label: 'Fastify', patterns: [/\bfastify\b/i] },
  { id: 'prisma', label: 'Prisma', patterns: [/\bprisma\b/i, /@prisma\/client/] },
  { id: 'supabase', label: 'Supabase', patterns: [/\bsupabase\b/i, /createClient\s*\(/] },
  { id: 'firebase', label: 'Firebase', patterns: [/\bfirebase\b/i] },
  { id: 'graphql_server', label: 'GraphQL server (Apollo etc.)', patterns: [/apollo-server|@apollo\/server/i] },
  { id: 'redux', label: 'Redux', patterns: [/\bredux\b/i, /configureStore\s*\(/] },
  { id: 'react_query', label: 'TanStack/React Query', patterns: [/useQuery\s*\(/, /@tanstack\/react-query/] },
  { id: 'trpc', label: 'tRPC', patterns: [/\btrpc\b/i, /@trpc\//] },
  { id: 'drizzle', label: 'Drizzle ORM', patterns: [/\bdrizzle-orm\b/i] },
  { id: 'next_api', label: 'Next.js API route handlers', patterns: [/export\s+(?:async\s+)?function\s+(?:GET|POST|PUT|DELETE|PATCH)\b/] },
]

export interface FileEvidence {
  path: string
  role: string
  exports: string[]
  components: string[]
  hooksDefined: string[]
  hooksUsed: string[]
  servicesUsed: string[]
  stateSignals: string[]
  eventSignals: string[]
  importsTo: string[]
  importedByFrom: string[]
}

export interface VerifiedImportEdge {
  from: string
  to: string
}

export interface TermVerification {
  term: string
  status: ConfidenceLabel
  foundIn: string[]
}

export interface TechVerification {
  label: string
  status: ConfidenceLabel
  foundIn: string[]
}

export interface EvidencePack {
  filesUsed: FileEvidence[]
  verifiedEdges: VerifiedImportEdge[]
  allIndexedPaths: string[]
  termVerifications: TermVerification[]
  techVerifications: TechVerification[]
  symbolRegistry: Map<string, string[]>
}

export const STRICT_GROUNDING_RULES = `## STRICT GROUNDING MODE (mandatory)

You are a **code intelligence tool**, not a generic chatbot.

**Rules:**
1. ONLY state facts supported by VERIFIED EVIDENCE below or quoted excerpts.
2. NEVER invent APIs, REST endpoints, databases (MongoDB, Postgres, etc.), Axios/fetch wrappers, server routes, hooks, or services unless listed under VERIFIED EVIDENCE.
3. NEVER paste fake code and imply it exists in the repo. Hypothetical examples must be labeled: "EXAMPLE ONLY (not in repo)".
4. Use confidence labels: **[CONFIRMED from repo]** · **[LIKELY inferred]** · **[NOT FOUND in repo]**.
5. If the user asks about something not in evidence, say **NOT FOUND** — do not guess.

**Required response format (use these exact headings):**

### FILES USED
For each file: path + symbols confirmed (functions, components, hooks, exports).

### CONFIRMED FLOW
Only import relationships and flows explicitly listed in VERIFIED EVIDENCE or excerpts.

### POSSIBLE INFERENCE
Optional; must be labeled [LIKELY inferred] and based on confirmed files only.

### NOT FOUND
Architecture pieces, libraries, or files the user asked about but are absent from the index.`

export const GROUNDED_RESPONSE_FORMAT = `### FILES USED
### CONFIRMED FLOW
### POSSIBLE INFERENCE
### NOT FOUND`

function nodeToEvidence(node: RepoGraphNode): FileEvidence {
  return {
    path: node.path,
    role: node.role,
    exports: [...node.exports],
    components: [...node.components],
    hooksDefined: [...node.hooksDefined],
    hooksUsed: [...node.hooksUsed],
    servicesUsed: [...node.servicesUsed],
    stateSignals: [...node.stateSignals],
    eventSignals: [...node.eventSignals],
    importsTo: [...node.imports],
    importedByFrom: [...node.importedBy],
  }
}

function buildSymbolRegistry(files: FileEvidence[]): Map<string, string[]> {
  const reg = new Map<string, string[]>()
  const add = (sym: string, path: string) => {
    if (!sym || sym === 'default') return
    const list = reg.get(sym) ?? []
    if (!list.includes(path)) list.push(path)
    reg.set(sym, list)
  }
  for (const f of files) {
    f.exports.forEach((s) => add(s, f.path))
    f.components.forEach((s) => add(s, f.path))
    f.hooksDefined.forEach((s) => add(s, f.path))
    f.hooksUsed.forEach((s) => add(s, f.path))
    f.servicesUsed.forEach((s) => add(s, f.path))
  }
  return reg
}

function verifyImportEdges(
  graph: RepoGraphSnapshot,
  paths: Set<string>
): VerifiedImportEdge[] {
  const edges: VerifiedImportEdge[] = []
  for (const path of paths) {
    const node = graph.nodes[path]
    if (!node) continue
    for (const to of node.imports) {
      if (graph.nodes[to] && paths.has(to)) {
        edges.push({ from: path, to })
      }
    }
  }
  return edges
}

async function loadCorpusText(projectId: string): Promise<{ path: string; content: string }[]> {
  const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
  return files.map((f) => ({ path: f.path, content: f.content }))
}

function scanTechInCorpus(
  corpus: { path: string; content: string }[]
): TechVerification[] {
  return TECH_EVIDENCE_CHECKS.map(({ label, patterns }) => {
    const foundIn: string[] = []
    for (const { path, content } of corpus) {
      if (patterns.some((p) => p.test(content))) foundIn.push(path)
    }
    return {
      label,
      status: foundIn.length > 0 ? 'CONFIRMED' : ('NOT_FOUND' as ConfidenceLabel),
      foundIn: foundIn.slice(0, 5),
    }
  })
}

function verifyQueryTerms(
  query: string,
  corpus: { path: string; content: string }[],
  graph: RepoGraphSnapshot
): TermVerification[] {
  const tokens = tokenizeQuery(query).filter((t) => t.length > 2)
  const results: TermVerification[] = []

  for (const term of tokens.slice(0, 12)) {
    const foundIn: string[] = []
    for (const { path, content } of corpus) {
      if (
        path.toLowerCase().includes(term) ||
        content.toLowerCase().includes(term)
      ) {
        foundIn.push(path)
      }
    }
    if (foundIn.length === 0) {
      for (const [path, node] of Object.entries(graph.nodes)) {
        const blob = `${path} ${node.components.join(' ')} ${node.hooksDefined.join(' ')} ${node.exports.join(' ')}`.toLowerCase()
        if (blob.includes(term)) foundIn.push(path)
      }
    }
    results.push({
      term,
      status: foundIn.length > 0 ? 'CONFIRMED' : 'NOT_FOUND',
      foundIn: [...new Set(foundIn)].slice(0, 5),
    })
  }

  return results
}

export async function buildEvidencePack(
  projectId: string,
  graph: RepoGraphSnapshot,
  paths: string[],
  userQuery: string
): Promise<EvidencePack> {
  const pathSet = new Set(paths.filter((p) => graph.nodes[p]))
  const filesUsed = [...pathSet].map((p) => nodeToEvidence(graph.nodes[p]))
  const corpus = await loadCorpusText(projectId)
  const allIndexedPaths = corpus.map((c) => c.path)

  return {
    filesUsed,
    verifiedEdges: verifyImportEdges(graph, pathSet),
    allIndexedPaths,
    termVerifications: verifyQueryTerms(userQuery, corpus, graph),
    techVerifications: scanTechInCorpus(corpus),
    symbolRegistry: buildSymbolRegistry(filesUsed),
  }
}

export function symbolExistsInEvidence(
  pack: EvidencePack,
  symbol: string
): { exists: boolean; paths: string[] } {
  const paths = pack.symbolRegistry.get(symbol) ?? []
  return { exists: paths.length > 0, paths }
}

export function formatEvidencePackMarkdown(
  pack: EvidencePack,
  strict: boolean
): string {
  const lines: string[] = [
    '## VERIFIED EVIDENCE (indexed repository only)',
    '',
    'The assistant MUST NOT claim anything outside this section unless marked [LIKELY inferred] or "EXAMPLE ONLY".',
    '',
  ]

  lines.push('### FILES USED (confirmed indexed paths)')
  if (pack.filesUsed.length === 0) {
    lines.push('- (no files selected — say NOT FOUND)')
  }
  for (const f of pack.filesUsed) {
    const parts: string[] = [`- **\`${f.path}\`** (${f.role})`]
    if (f.exports.length) parts.push(`  - exports: ${f.exports.join(', ')}`)
    if (f.components.length) parts.push(`  - components: ${f.components.join(', ')}`)
    if (f.hooksDefined.length) parts.push(`  - hooks defined: ${f.hooksDefined.join(', ')}`)
    if (f.hooksUsed.length) parts.push(`  - hooks used: ${f.hooksUsed.join(', ')}`)
    if (f.servicesUsed.length) parts.push(`  - services: ${f.servicesUsed.join(', ')}`)
    if (f.stateSignals.length) parts.push(`  - state: ${f.stateSignals.join(', ')}`)
    if (f.eventSignals.length) parts.push(`  - events: ${f.eventSignals.join(', ')}`)
    lines.push(parts.join('\n'))
  }

  lines.push('', '### CONFIRMED IMPORT EDGES (both files indexed)')
  if (pack.verifiedEdges.length === 0) lines.push('- none in selected set')
  for (const e of pack.verifiedEdges.slice(0, 40)) {
    lines.push(`- [CONFIRMED] \`${e.from}\` → imports → \`${e.to}\``)
  }

  lines.push('', '### QUERY TERMS')
  for (const t of pack.termVerifications) {
    const label = t.status === 'CONFIRMED' ? 'CONFIRMED' : 'NOT FOUND'
    lines.push(
      `- [${label}] "${t.term}"${t.foundIn.length ? `: ${t.foundIn.map((p) => `\`${p}\``).join(', ')}` : ''}`
    )
  }

  lines.push('', '### TECH / ARCHITECTURE (whole repo scan)')
  for (const tech of pack.techVerifications) {
    const label = tech.status === 'CONFIRMED' ? 'CONFIRMED' : 'NOT FOUND'
    lines.push(
      `- [${label}] ${tech.label}${tech.foundIn.length ? `: ${tech.foundIn.map((p) => `\`${p}\``).join(', ')}` : ' — do NOT claim this exists'}`
    )
  }

  const notFoundTech = pack.techVerifications.filter((t) => t.status === 'NOT_FOUND')
  if (notFoundTech.length > 0) {
    lines.push('', '### NOT FOUND (do not invent)')
    for (const t of notFoundTech) {
      lines.push(`- ${t.label}`)
    }
  }

  if (strict) {
    lines.push('', STRICT_GROUNDING_RULES)
    lines.push('', `Use response headings: ${GROUNDED_RESPONSE_FORMAT}`)
  } else {
    lines.push(
      '',
      '**Grounding:** Prefer [CONFIRMED from repo] claims. Label guesses [LIKELY inferred]. Missing items → [NOT FOUND in repo].'
    )
  }

  return lines.join('\n')
}
