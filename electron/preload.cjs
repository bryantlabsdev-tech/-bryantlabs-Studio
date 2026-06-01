const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },

  selectRepoFolder: (projectId) => ipcRenderer.invoke('repo:select-folder', projectId),
  getRepoPath: (projectId) => ipcRenderer.invoke('repo:get-path', projectId),
  setRepoPath: (projectId, folderPath) =>
    ipcRenderer.invoke('repo:set-path', projectId, folderPath),
  clearRepoPath: (projectId) => ipcRenderer.invoke('repo:clear-path', projectId),

  openFolderDialog: (options) => ipcRenderer.invoke('dialog:open-folder', options),
  openFileDialog: (options) => ipcRenderer.invoke('dialog:open-file', options),
  saveFileDialog: (options) => ipcRenderer.invoke('dialog:save-file', options),

  getRecentFolders: () => ipcRenderer.invoke('recent:get-folders'),
  addRecentFolder: (entry) => ipcRenderer.invoke('recent:add-folder', entry),
  clearRecentFolders: () => ipcRenderer.invoke('recent:clear-folders'),

  onAppMenuAction: (callback) => {
    const handler = (_e, payload) => callback(payload)
    ipcRenderer.on('app-menu:action', handler)
    return () => ipcRenderer.removeListener('app-menu:action', handler)
  },
  notifyRecentsChanged: () => ipcRenderer.send('menu:refresh-recents'),
  scanRepoDisk: (projectId) => ipcRenderer.invoke('repo:scan-disk', projectId),
  listRepoPaths: (projectId) => ipcRenderer.invoke('repo:list-paths', projectId),

  selectParentFolder: () => ipcRenderer.invoke('project:select-parent-folder'),
  getDefaultParentFolder: () => ipcRenderer.invoke('project:get-default-parent'),
  checkAbsolutePath: (absolutePath) => ipcRenderer.invoke('project:check-path', absolutePath),
  scaffoldProject: (projectId, absolutePath, files, options) =>
    ipcRenderer.invoke('project:scaffold', projectId, absolutePath, files, options),
  runNpmInstall: (projectId, options) =>
    ipcRenderer.invoke('project:npm-install', projectId, options),

  runProjectCommand: (projectId, command) =>
    ipcRenderer.invoke('dev-server:run-command', projectId, command),
  startDevServer: (projectId, command, options) =>
    ipcRenderer.invoke('dev-server:start', projectId, command, options),
  stopDevServer: (projectId) => ipcRenderer.invoke('dev-server:stop', projectId),
  restartDevServer: (projectId, command, options) =>
    ipcRenderer.invoke('dev-server:restart', projectId, command, options),
  getDevServerStatus: (projectId) => ipcRenderer.invoke('dev-server:status', projectId),
  onDevServerLog: (callback) => {
    const handler = (_e, entry) => callback(entry)
    ipcRenderer.on('dev-server:log', handler)
    return () => ipcRenderer.removeListener('dev-server:log', handler)
  },
  onDevServerStatus: (callback) => {
    const handler = (_e, status) => callback(status)
    ipcRenderer.on('dev-server:status', handler)
    return () => ipcRenderer.removeListener('dev-server:status', handler)
  },

  openPreviewExternal: (url) => ipcRenderer.invoke('preview:open-external', url),
  inspectPreviewDom: (projectId, url, options) =>
    ipcRenderer.invoke('preview:inspect-dom', projectId, url, options),

  createTerminal: (projectId, cols, rows) =>
    ipcRenderer.invoke('terminal:create', projectId, cols, rows),
  writeTerminal: (id, data, options) =>
    ipcRenderer.invoke('terminal:write', id, data, options),
  resizeTerminal: (id, cols, rows) =>
    ipcRenderer.invoke('terminal:resize', id, cols, rows),
  killTerminal: (id) => ipcRenderer.invoke('terminal:kill', id),
  listTerminals: (projectId) => ipcRenderer.invoke('terminal:list', projectId),
  attachTerminal: (id) => ipcRenderer.invoke('terminal:attach', id),
  onTerminalOutput: (callback) => {
    const handler = (_e, payload) => callback(payload)
    ipcRenderer.on('terminal:output', handler)
    return () => ipcRenderer.removeListener('terminal:output', handler)
  },
  onTerminalExit: (callback) => {
    const handler = (_e, payload) => callback(payload)
    ipcRenderer.on('terminal:exit', handler)
    return () => ipcRenderer.removeListener('terminal:exit', handler)
  },

  checkDestructiveCommand: (command) =>
    ipcRenderer.invoke('shell:check-destructive', command),

  detectSystemTools: (force = false) => ipcRenderer.invoke('tools:detect', force),
  getSystemTools: () => ipcRenderer.invoke('tools:get'),
  setSystemToolOverrides: (overrides) =>
    ipcRenderer.invoke('tools:set-overrides', overrides),
  runShellCommand: (projectId, command, options) =>
    ipcRenderer.invoke('tools:run-command', projectId, command, options),
  runShellCommandStream: (projectId, command, options) =>
    ipcRenderer.invoke('tools:run-command-stream', projectId, command, options),
  abortShellCommandStream: (streamId) =>
    ipcRenderer.invoke('tools:abort-command-stream', streamId),
  onAgentShellChunk: (callback) => {
    const handler = (_e, payload) => callback(payload)
    ipcRenderer.on('agent-shell:chunk', handler)
    return () => ipcRenderer.removeListener('agent-shell:chunk', handler)
  },
  onAgentShellDone: (callback) => {
    const handler = (_e, payload) => callback(payload)
    ipcRenderer.on('agent-shell:done', handler)
    return () => ipcRenderer.removeListener('agent-shell:done', handler)
  },

  readFile: (projectId, filePath) =>
    ipcRenderer.invoke('fs:read-file', projectId, filePath),
  writeFile: (projectId, filePath, content) =>
    ipcRenderer.invoke('fs:write-file', projectId, filePath, content),
  readAbsoluteFile: (absolutePath) => ipcRenderer.invoke('fs:read-absolute', absolutePath),
  writeAbsoluteFile: (absolutePath, content) =>
    ipcRenderer.invoke('fs:write-absolute', absolutePath, content),
  getAgentSourceRoot: () => ipcRenderer.invoke('agent:get-source-root'),
  attemptAgentSelfRepair: (parsed) =>
    ipcRenderer.invoke('agent:attempt-self-repair', parsed),
  deleteFile: (projectId, filePath) =>
    ipcRenderer.invoke('fs:delete-file', projectId, filePath),
  revealInFinder: (projectId, filePath) =>
    ipcRenderer.invoke('fs:reveal-in-finder', projectId, filePath),

  gitIsRepo: (projectId) => ipcRenderer.invoke('git:is-repo', projectId),
  gitStatus: (projectId) => ipcRenderer.invoke('git:status', projectId),
  gitDiff: (projectId, filePath) => ipcRenderer.invoke('git:diff', projectId, filePath),
  gitStage: (projectId, filePath) => ipcRenderer.invoke('git:stage', projectId, filePath),
  gitUnstage: (projectId, filePath) => ipcRenderer.invoke('git:unstage', projectId, filePath),
  gitCommit: (projectId, message) => ipcRenderer.invoke('git:commit', projectId, message),
})
