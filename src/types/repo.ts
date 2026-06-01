export interface RepoMeta {
  projectId: string
  folderName: string
  fileCount: number
  indexedAt: number
  status: 'idle' | 'scanning' | 'ready' | 'error'
  errorMessage?: string
  hasPersistedHandle: boolean
  /** Structural analysis (imports, components, flows) */
  graphBuiltAt?: number
  graphNodeCount?: number
  graphEdgeCount?: number
  symbolGraphBuiltAt?: number
  symbolGraphSymbolCount?: number
  /** Semantic embedding index (Ollama) */
  semanticIndexedAt?: number
  semanticChunkCount?: number
}

export interface RepoEmbeddingChunk {
  id?: number
  projectId: string
  path: string
  chunkIndex: number
  content: string
  embedding: number[]
  model: string
  indexedAt: number
}

export interface RepoFileRecord {
  id?: number
  projectId: string
  path: string
  name: string
  extension: string
  size: number
  content: string
  indexedAt: number
}

export interface RepoHandleRecord {
  projectId: string
  handle: FileSystemDirectoryHandle
}

export interface RepoSearchHit {
  path: string
  name: string
  extension: string
  score: number
  snippets: string[]
  sourceTier: 'source' | 'generated'
}

export type RepoFileRole =
  | 'page'
  | 'component'
  | 'hook'
  | 'service'
  | 'store'
  | 'api'
  | 'util'
  | 'config'
  | 'unknown'

export interface RepoGraphNode {
  path: string
  role: RepoFileRole
  exports: string[]
  components: string[]
  hooksUsed: string[]
  hooksDefined: string[]
  servicesUsed: string[]
  stateSignals: string[]
  eventSignals: string[]
  imports: string[]
  importedBy: string[]
}

export interface RepoGraphEdge {
  from: string
  to: string
  type: 'import'
}

export interface RepoGraphSnapshot {
  projectId: string
  builtAt: number
  nodes: Record<string, RepoGraphNode>
  edges: RepoGraphEdge[]
}

export type RepoTraceMode =
  | 'auto'
  | 'related'
  | 'event'
  | 'state'
  | 'imports'
  | 'minimal'

export interface RepoReasoningResult {
  seedPaths: string[]
  expandedPaths: string[]
  traceMode: RepoTraceMode
  markdown: string
  hits: RepoSearchHit[]
}

export interface RepoScanProgress {
  projectId: string
  scanned: number
  phase: 'scanning' | 'saving' | 'analyzing'
}
