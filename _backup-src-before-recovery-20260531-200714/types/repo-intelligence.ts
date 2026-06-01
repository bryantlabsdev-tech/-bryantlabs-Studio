/** Per-file intelligence derived from repo graph + run history */
export interface FileIntelRecord {
  path: string
  role: string
  exports: string[]
  components: string[]
  hooksUsed: string[]
  hooksDefined: string[]
  imports: string[]
  importedBy: string[]
  editCount: number
  failCount: number
  lastEditedAt?: number
  lastFailedAt?: number
}

export interface RepoIntelligenceSnapshot {
  projectId: string
  builtAt: number
  symbolCount: number
  graphBuiltAt?: number
  files: Record<string, FileIntelRecord>
  /** Most edited in recent runs */
  hotPaths: string[]
  /** Recent validation / diagnostic failures */
  failingPaths: string[]
  /** Component → component import edges */
  componentLinks: Array<{ from: string; to: string }>
}
