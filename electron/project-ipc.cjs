const path = require('path')
const fs = require('fs')
const os = require('os')
const { dialog } = require('electron')
const { spawnNpmInstall } = require('./node-tools.cjs')

function registerProjectIpc(ipcMain, getRepoPath, setRepoPath, saveRepoPaths) {
  ipcMain.handle('project:get-default-parent', async () => {
    const parent = path.join(os.homedir(), 'Desktop', 'APPS')
    try {
      fs.mkdirSync(parent, { recursive: true })
    } catch {
      /* ignore */
    }
    return { ok: true, path: parent }
  })

  ipcMain.handle('project:select-parent-folder', async (event) => {
    const win = require('electron').BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(win ?? undefined, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select parent folder for new project',
    })
    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, path: null }
    }
    return { ok: true, path: result.filePaths[0] }
  })

  ipcMain.handle('project:check-path', async (_e, absolutePath) => {
    if (!absolutePath) return { exists: false, isEmptyDir: false, isDirectory: false }
    if (!fs.existsSync(absolutePath)) {
      return { exists: false, isEmptyDir: false, isDirectory: false }
    }
    const stat = fs.statSync(absolutePath)
    if (!stat.isDirectory()) {
      return { exists: true, isEmptyDir: false, isDirectory: false }
    }
    const entries = fs.readdirSync(absolutePath)
    return { exists: true, isEmptyDir: entries.length === 0, isDirectory: true }
  })

  const MAX_FOLDER_SEGMENT = 32
  const MAX_ABSOLUTE_PATH = 240

  function validateScaffoldPath(absolutePath) {
    if (!absolutePath || typeof absolutePath !== 'string') {
      return { ok: false, error: 'Invalid path' }
    }
    if (absolutePath.length > MAX_ABSOLUTE_PATH) {
      return {
        ok: false,
        error: `Project path is too long (${absolutePath.length} characters). Use a shorter project name.`,
      }
    }
    const segment = path.basename(absolutePath)
    if (!segment || segment.length > MAX_FOLDER_SEGMENT) {
      return {
        ok: false,
        error: `Project folder name must be ${MAX_FOLDER_SEGMENT} characters or fewer.`,
      }
    }
    if (/[/\\?%*:|"<>]/.test(segment)) {
      return { ok: false, error: 'Project folder name contains invalid characters.' }
    }
    return { ok: true }
  }

  ipcMain.handle('project:scaffold', async (_e, projectId, absolutePath, files, options = {}) => {
    const overwrite = !!options.overwrite
    const pathCheck = validateScaffoldPath(absolutePath)
    if (!pathCheck.ok) return { ok: false, error: pathCheck.error }

    if (fs.existsSync(absolutePath)) {
      const stat = fs.statSync(absolutePath)
      if (!stat.isDirectory()) {
        return { ok: false, error: 'Path exists and is not a folder' }
      }
      const entries = fs.readdirSync(absolutePath)
      if (entries.length > 0 && !overwrite) {
        return { ok: false, error: 'FOLDER_NOT_EMPTY', code: 'FOLDER_NOT_EMPTY' }
      }
    } else {
      fs.mkdirSync(absolutePath, { recursive: true })
    }

    for (const file of files) {
      const rel = file.path.replace(/\\/g, '/').replace(/^\//, '')
      if (rel.includes('..')) continue
      const full = path.join(absolutePath, rel)
      if (fs.existsSync(full) && !overwrite) {
        return { ok: false, error: `File already exists: ${rel}`, code: 'FILE_EXISTS' }
      }
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, file.content, 'utf8')
    }

    if (!options.preserveLinkedRepoPath) {
      setRepoPath(projectId, absolutePath)
      saveRepoPaths()
    }

    return { ok: true, path: absolutePath }
  })

  ipcMain.handle('project:npm-install', async (event, projectId, options = {}) => {
    const cwd =
      (typeof options.cwd === 'string' && options.cwd.trim()) || getRepoPath(projectId)
    if (!cwd) return { ok: false, error: 'No project folder linked' }

    return new Promise((resolve) => {
      spawnNpmInstall(cwd, {
        onLog: (text) => {
          if (event.sender && !event.sender.isDestroyed()) {
            event.sender.send('dev-server:log', { ts: Date.now(), line: text })
          }
        },
        onDone: (result) => resolve(result),
      })
    })
  })
}

module.exports = { registerProjectIpc }
