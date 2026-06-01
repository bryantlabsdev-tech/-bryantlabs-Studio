const path = require('path')
const fs = require('fs')
const { dialog } = require('electron')

function registerDialogIpc(ipcMain, getMainWindow, getRepoPath) {
  ipcMain.handle('dialog:open-folder', async (event, options = {}) => {
    const win = require('electron').BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    const defaultPath =
      options.defaultPath ??
      (options.projectId ? getRepoPath(options.projectId) : null) ??
      undefined

    const result = await dialog.showOpenDialog(win ?? undefined, {
      properties: ['openDirectory'],
      title: options.title ?? 'Open Folder',
      defaultPath: defaultPath || undefined,
    })
    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, path: null }
    }
    const folderPath = result.filePaths[0]
    return {
      ok: true,
      path: folderPath,
      name: path.basename(folderPath),
    }
  })

  ipcMain.handle('dialog:open-file', async (event, options = {}) => {
    const win = require('electron').BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    const defaultPath =
      options.defaultPath ??
      (options.projectId ? getRepoPath(options.projectId) : null) ??
      undefined

    const result = await dialog.showOpenDialog(win ?? undefined, {
      properties: ['openFile'],
      title: options.title ?? 'Open File',
      defaultPath: defaultPath || undefined,
      filters: options.filters ?? [
        { name: 'Code', extensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'css', 'html', 'md', 'py', 'go', 'rs'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    })
    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, path: null }
    }
    const filePath = result.filePaths[0]
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: 'File not found' }
    }
    const stat = fs.statSync(filePath)
    if (!stat.isFile()) {
      return { ok: false, error: 'Not a file' }
    }
    return { ok: true, path: filePath, name: path.basename(filePath) }
  })

  ipcMain.handle('dialog:save-file', async (event, options = {}) => {
    const win = require('electron').BrowserWindow.fromWebContents(event.sender) ?? getMainWindow()
    const defaultPath =
      options.defaultPath ??
      (options.projectId ? getRepoPath(options.projectId) : null) ??
      undefined

    const result = await dialog.showSaveDialog(win ?? undefined, {
      title: options.title ?? 'Save As',
      defaultPath: defaultPath || undefined,
      filters: options.filters ?? [
        { name: 'Code', extensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'css', 'html', 'md'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    })
    if (result.canceled || !result.filePath) {
      return { ok: false, path: null }
    }
    return { ok: true, path: result.filePath, name: path.basename(result.filePath) }
  })
}

module.exports = { registerDialogIpc }
