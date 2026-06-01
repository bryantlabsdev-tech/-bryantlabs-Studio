const { ipcMain, dialog, shell, app } = require('electron')
const path = require('path')
const fs = require('fs')
const { spawn } = require('child_process')
const os = require('os')
const { isDestructiveCommand } = require('./safety.cjs')
const { registerToolsIpc, getTools, rewriteCommand } = require('./node-tools.cjs')

const {
  launchDevServerProcess,
  runProjectCommand,
  stopDevServer,
  restartDevServer,
  getStatusPayload,
  cleanupAllDevServers,
} = require('./dev-server.cjs')

const {
  createTerminal,
  attachTerminal,
  listTerminals,
  writeTerminal,
  resizeTerminal,
  killTerminal,
  cleanupAllTerminals,
} = require('./terminal-manager.cjs')

const repoPaths = new Map()

function pathsFile() {
  return path.join(app.getPath('userData'), 'repo-paths.json')
}

function loadRepoPaths() {
  try {
    const raw = fs.readFileSync(pathsFile(), 'utf8')
    const obj = JSON.parse(raw)
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string') repoPaths.set(k, v)
    }
  } catch {
    /* first run */
  }
}

function saveRepoPaths() {
  const obj = Object.fromEntries(repoPaths)
  fs.mkdirSync(path.dirname(pathsFile()), { recursive: true })
  fs.writeFileSync(pathsFile(), JSON.stringify(obj, null, 2))
}

function getRepoPath(projectId) {
  return repoPaths.get(projectId) ?? null
}

function setRepoPath(projectId, folderPath) {
  repoPaths.set(projectId, folderPath)
}

function clearRepoPath(projectId) {
  repoPaths.delete(projectId)
  saveRepoPaths()
}

function registerIpcHandlers(getMainWindow) {
  loadRepoPaths()
  registerToolsIpc(ipcMain, { getRepoPath })
  void getTools(true)
  const { registerFsIpc } = require('./fs-ipc.cjs')
  const { registerGitIpc } = require('./git-ipc.cjs')
  const { registerRepoScanIpc, registerRepoListPathsHandler } = require('./repo-scan.cjs')
  const { registerProjectIpc } = require('./project-ipc.cjs')
  const { registerDialogIpc } = require('./dialog-ipc.cjs')
  const { registerRecentFoldersIpc } = require('./recent-folders.cjs')
  registerFsIpc(ipcMain, getRepoPath)
  registerGitIpc(ipcMain, getRepoPath)
  registerRepoScanIpc(ipcMain, getRepoPath)
  // Belt-and-suspenders: ensure list-paths exists even if scan module was cached without it
  registerRepoListPathsHandler(ipcMain, getRepoPath)
  registerProjectIpc(ipcMain, getRepoPath, setRepoPath, saveRepoPaths)
  registerDialogIpc(ipcMain, getMainWindow, getRepoPath)
  registerRecentFoldersIpc(ipcMain)

  ipcMain.handle('repo:select-folder', async (_e, projectId) => {
    const win = getMainWindow()
    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory'],
      title: 'Select repository folder',
    })
    if (result.canceled || !result.filePaths[0]) return { ok: false, path: null }
    const folderPath = result.filePaths[0]
    repoPaths.set(projectId, folderPath)
    saveRepoPaths()
    return { ok: true, path: folderPath, name: path.basename(folderPath) }
  })

  ipcMain.handle('repo:get-path', async (_e, projectId) => {
    const p = repoPaths.get(projectId)
    return { path: p ?? null }
  })

  ipcMain.handle('repo:set-path', async (_e, projectId, folderPath) => {
    if (!folderPath || !fs.existsSync(folderPath)) {
      return { ok: false, error: 'Invalid path' }
    }
    repoPaths.set(projectId, folderPath)
    saveRepoPaths()
    return { ok: true, path: folderPath }
  })

  ipcMain.handle('repo:clear-path', async (_e, projectId) => {
    if (projectId) clearRepoPath(projectId)
    return { ok: true }
  })

  ipcMain.handle('dev-server:run-command', async (event, projectId, command) => {
    const cwd = repoPaths.get(projectId)
    if (!cwd) {
      return { ok: false, error: 'No repo folder linked. Select a repository folder first.' }
    }
    return runProjectCommand(event, projectId, cwd, command)
  })

  ipcMain.handle('dev-server:start', async (event, projectId, command = 'npm run dev', options = {}) => {
    const cwd = options?.cwd || repoPaths.get(projectId)
    if (!cwd) {
      return { ok: false, error: 'No repo folder linked. Select a repository folder first.' }
    }
    return launchDevServerProcess(event, projectId, cwd, command, options)
  })

  ipcMain.handle('dev-server:stop', async (event, projectId) => {
    return stopDevServer(projectId ?? null, event.sender)
  })

  ipcMain.handle('dev-server:restart', async (event, projectId, command = 'npm run dev', options = {}) => {
    const cwd = options?.cwd || repoPaths.get(projectId)
    if (!cwd) {
      return { ok: false, error: 'No repo folder linked. Select a repository folder first.' }
    }
    return restartDevServer(event, projectId, cwd, command, options)
  })

  ipcMain.handle('dev-server:status', async (_e, projectId) => {
    return getStatusPayload(projectId ?? null)
  })

  ipcMain.handle('preview:open-external', async (_e, url) => {
    if (url?.startsWith('http://') || url?.startsWith('https://')) {
      await shell.openExternal(url)
      return { ok: true }
    }
    return { ok: false, error: 'Invalid URL' }
  })

  const { inspectPreviewDomInHiddenWindow } = require('./preview-dom-inspect.cjs')
  ipcMain.handle('preview:inspect-dom', async (_e, _projectId, url, options = {}) => {
    const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : 12_000
    return inspectPreviewDomInHiddenWindow(url, timeoutMs)
  })

  ipcMain.handle('terminal:create', async (_e, projectId, cols = 80, rows = 24) => {
    return createTerminal(projectId, cols, rows, getRepoPath)
  })

  ipcMain.handle('terminal:attach', async (_e, id) => attachTerminal(id))

  ipcMain.handle('terminal:write', async (_e, id, data, options = {}) => {
    return writeTerminal(id, data, options)
  })

  ipcMain.handle('terminal:resize', async (_e, id, cols, rows) => {
    return resizeTerminal(id, cols, rows)
  })

  ipcMain.handle('terminal:kill', async (_e, id) => killTerminal(id))

  ipcMain.handle('terminal:list', async (_e, projectId) => listTerminals(projectId ?? null))

  ipcMain.handle('shell:check-destructive', async (_e, command) => {
    return { destructive: isDestructiveCommand(command) }
  })

  ipcMain.handle('agent:get-source-root', async () => {
    return { ok: true, path: path.join(__dirname, '..') }
  })

  const { registerAgentSelfRepairIpc } = require('./agent-self-repair.cjs')
  registerAgentSelfRepairIpc(ipcMain)
}

function cleanupProcesses() {
  cleanupAllDevServers()
  cleanupAllTerminals()
}

module.exports = { registerIpcHandlers, cleanupProcesses }
