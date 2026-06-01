export type DevServerStatus = 'stopped' | 'starting' | 'running' | 'error'

export interface DevServerLogEntry {
  ts: number
  line: string
  projectId?: string | null
}

export interface DevServerSessionInfo {
  projectId: string
  cwd: string
  command: string
  status: DevServerStatus
  port: number | null
  previewUrl: string | null
  pid: number | null
  startedAt: number
  alive: boolean
  /** Child process is running */
  processAlive?: boolean
  /** HTTP probe to previewUrl succeeded */
  previewReachable?: boolean
  lastHealthAt?: number
}

export interface DevServerStartResult {
  ok: boolean
  cwd?: string
  command?: string
  error?: string
  code?: string
  reused?: boolean
  warning?: string
  previewUrl?: string | null
  port?: number | null
  pid?: number | null
  alternatePort?: boolean
  /** True when OS port was taken and a new port was selected */
  alternatePortAssigned?: boolean
}

export interface DevServerStatusPayload {
  status: DevServerStatus
  logs: DevServerLogEntry[]
  session: DevServerSessionInfo | null
  servers: DevServerSessionInfo[]
}

export interface ElectronAPI {
  isDesktop: boolean
  platform: string
  versions: { electron: string; chrome: string }

  selectRepoFolder: (projectId: string) => Promise<{
    ok: boolean
    path: string | null
    name?: string
    error?: string
  }>
  getRepoPath: (projectId: string) => Promise<{ path: string | null }>
  setRepoPath: (
    projectId: string,
    folderPath: string
  ) => Promise<{ ok: boolean; path?: string; error?: string }>
  clearRepoPath: (projectId: string) => Promise<{ ok: boolean }>

  openFolderDialog: (options?: {
    projectId?: string
    defaultPath?: string
    title?: string
  }) => Promise<{ ok: boolean; path: string | null; name?: string; error?: string }>
  openFileDialog: (options?: {
    projectId?: string
    defaultPath?: string
    title?: string
    filters?: Array<{ name: string; extensions: string[] }>
  }) => Promise<{ ok: boolean; path: string | null; name?: string; error?: string }>
  saveFileDialog: (options?: {
    projectId?: string
    defaultPath?: string
    title?: string
    filters?: Array<{ name: string; extensions: string[] }>
  }) => Promise<{ ok: boolean; path: string | null; name?: string; error?: string }>

  getRecentFolders: () => Promise<{
    ok: boolean
    items: Array<{
      path: string
      name: string
      projectId: string | null
      openedAt: number
    }>
  }>
  addRecentFolder: (entry: {
    path: string
    name?: string
    projectId?: string | null
  }) => Promise<{ ok: boolean; items: unknown[] }>
  clearRecentFolders: () => Promise<{ ok: boolean; items: unknown[] }>
  notifyRecentsChanged?: () => void

  onAppMenuAction: (
    callback: (payload: { action: string; payload?: unknown }) => void
  ) => () => void
  scanRepoDisk: (projectId: string) => Promise<{
    ok: boolean
    files?: import('@/types/repo').RepoFileRecord[]
    folderName?: string
    error?: string
  }>
  /** Lightweight path list from disk (no file content). */
  listRepoPaths: (projectId: string) => Promise<{
    ok: boolean
    paths?: string[]
    folderName?: string
    error?: string
  }>

  selectParentFolder: () => Promise<{ ok: boolean; path: string | null }>
  getDefaultParentFolder: () => Promise<{ ok: boolean; path: string | null }>
  checkAbsolutePath: (absolutePath: string) => Promise<{
    exists: boolean
    isEmptyDir: boolean
    isDirectory: boolean
  }>
  scaffoldProject: (
    projectId: string,
    absolutePath: string,
    files: { path: string; content: string }[],
    options?: { overwrite?: boolean; preserveLinkedRepoPath?: boolean }
  ) => Promise<{ ok: boolean; path?: string; error?: string; code?: string }>
  runNpmInstall: (
    projectId: string,
    options?: { cwd?: string }
  ) => Promise<{ ok: boolean; error?: string }>

  runProjectCommand: (
    projectId: string,
    command: string
  ) => Promise<{
    ok: boolean
    command?: string
    output?: string
    error?: string
    code?: string
  }>
  startDevServer: (
    projectId: string,
    command?: string,
    options?: { forceNewPort?: boolean; cwd?: string }
  ) => Promise<DevServerStartResult>
  stopDevServer: (projectId?: string | null) => Promise<{ ok: boolean; error?: string }>
  restartDevServer: (
    projectId: string,
    command?: string,
    options?: { cwd?: string }
  ) => Promise<DevServerStartResult>
  getDevServerStatus: (projectId?: string | null) => Promise<DevServerStatusPayload>
  onDevServerLog: (callback: (entry: DevServerLogEntry) => void) => () => void
  onDevServerStatus: (callback: (payload: DevServerStatusPayload) => void) => () => void

  openPreviewExternal: (url: string) => Promise<{ ok: boolean; error?: string }>
  inspectPreviewDom?: (
    projectId: string,
    url: string | null,
    options?: { timeoutMs?: number }
  ) => Promise<import('@/lib/agent/preview-verification/types').PreviewDomSnapshot>

  createTerminal: (
    projectId: string,
    cols?: number,
    rows?: number
  ) => Promise<{
    ok: boolean
    id?: string
    cwd?: string
    mode?: string
    usingHome?: boolean
    reused?: boolean
    error?: string
  }>
  attachTerminal: (id: string) => Promise<{
    ok: boolean
    buffer?: string
    cwd?: string
    projectId?: string
    alive?: boolean
    exited?: boolean
    error?: string
  }>
  writeTerminal: (
    id: string,
    data: string,
    options?: boolean | { confirmed?: boolean; interactive?: boolean }
  ) => Promise<{ ok: boolean; requiresConfirmation?: boolean; reason?: string; error?: string; code?: string }>
  resizeTerminal: (id: string, cols: number, rows: number) => Promise<{ ok: boolean }>
  killTerminal: (id: string) => Promise<{ ok: boolean }>
  listTerminals: (projectId?: string | null) => Promise<{
    ok: boolean
    terminals: Array<{
      id: string
      cwd: string
      projectId: string
      alive: boolean
      exited: boolean
    }>
  }>
  onTerminalOutput: (callback: (payload: { id: string; data: string }) => void) => () => void
  onTerminalExit: (callback: (payload: { id: string; exitCode: number }) => void) => () => void

  checkDestructiveCommand: (command: string) => Promise<{ destructive: boolean }>

  detectSystemTools: (force?: boolean) => Promise<import('@/types').SystemToolsSnapshot>
  getSystemTools: () => Promise<import('@/types').SystemToolsSnapshot>
  setSystemToolOverrides: (overrides: {
    node?: string
    npm?: string
    npx?: string
  }) => Promise<import('@/types').SystemToolsSnapshot>
  runShellCommand: (
    projectId: string | null,
    command: string,
    options?: { timeoutMs?: number; cwd?: string }
  ) => Promise<{
    ok: boolean
    command: string
    output: string
    error?: string
    code?: string
  }>
  runShellCommandStream: (
    projectId: string | null,
    command: string,
    options?: { timeoutMs?: number }
  ) => Promise<{ ok: boolean; streamId: string; command?: string; error?: string }>
  abortShellCommandStream: (streamId: string) => Promise<{ ok: boolean }>
  onAgentShellChunk: (
    callback: (payload: { streamId: string; text: string }) => void
  ) => () => void
  onAgentShellDone: (
    callback: (payload: {
      streamId: string
      ok: boolean
      command?: string
      output?: string
      error?: string
      code?: string
    }) => void
  ) => () => void

  readFile: (
    projectId: string,
    path: string
  ) => Promise<{ ok: boolean; content?: string; path?: string; error?: string }>
  writeFile: (
    projectId: string,
    path: string,
    content: string
  ) => Promise<{ ok: boolean; path?: string; error?: string }>
  readAbsoluteFile: (
    absolutePath: string
  ) => Promise<{ ok: boolean; content?: string; path?: string; error?: string }>
  writeAbsoluteFile: (
    absolutePath: string,
    content: string
  ) => Promise<{ ok: boolean; path?: string; error?: string }>
  getAgentSourceRoot?: () => Promise<{ ok: boolean; path?: string }>
  attemptAgentSelfRepair?: (parsed: {
    kind: string
    message: string
    missingExport?: string
    modulePath?: string
    importingFile?: string
  }) => Promise<{
    ok: boolean
    patchApplied: boolean
    validationPassed: boolean
    logs: string[]
    userMessage: string
    patchDescription?: string
  }>
  deleteFile?: (
    projectId: string,
    path: string
  ) => Promise<{ ok: boolean; error?: string }>
  revealInFinder: (projectId: string, path: string) => Promise<{ ok: boolean }>

  gitIsRepo: (projectId: string) => Promise<{ ok: boolean; isRepo: boolean }>
  gitStatus: (projectId: string) => Promise<{
    ok: boolean
    files?: GitFileStatus[]
    branch?: string
    error?: string
  }>
  gitDiff: (
    projectId: string,
    path?: string
  ) => Promise<{ ok: boolean; diff?: string; error?: string }>
  gitStage: (projectId: string, path: string) => Promise<{ ok: boolean; error?: string }>
  gitUnstage: (projectId: string, path: string) => Promise<{ ok: boolean; error?: string }>
  gitCommit: (
    projectId: string,
    message: string
  ) => Promise<{ ok: boolean; error?: string; output?: string }>
}

export interface GitFileStatus {
  path: string
  status: 'modified' | 'added' | 'deleted' | 'untracked'
  staged: boolean
}
