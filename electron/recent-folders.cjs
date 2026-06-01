const path = require('path')
const fs = require('fs')
const { app } = require('electron')

const MAX_RECENT = 12

function recentFile() {
  return path.join(app.getPath('userData'), 'recent-folders.json')
}

function loadRecent() {
  try {
    const raw = fs.readFileSync(recentFile(), 'utf8')
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list
      .filter((e) => e && typeof e.path === 'string' && fs.existsSync(e.path))
      .slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

function saveRecent(list) {
  fs.mkdirSync(path.dirname(recentFile()), { recursive: true })
  fs.writeFileSync(recentFile(), JSON.stringify(list.slice(0, MAX_RECENT), null, 2))
}

function addRecentFolder(entry) {
  const { path: folderPath, name, projectId } = entry
  if (!folderPath || !fs.existsSync(folderPath)) return loadRecent()
  const stat = fs.statSync(folderPath)
  if (!stat.isDirectory()) return loadRecent()

  const list = loadRecent().filter((r) => r.path !== folderPath)
  list.unshift({
    path: folderPath,
    name: name || path.basename(folderPath),
    projectId: projectId ?? null,
    openedAt: Date.now(),
  })
  saveRecent(list)
  return list
}

function registerRecentFoldersIpc(ipcMain) {
  ipcMain.handle('recent:get-folders', async () => {
    return { ok: true, items: loadRecent() }
  })

  ipcMain.handle('recent:add-folder', async (_e, entry) => {
    const items = addRecentFolder(entry)
    return { ok: true, items }
  })

  ipcMain.handle('recent:clear-folders', async () => {
    saveRecent([])
    return { ok: true, items: [] }
  })
}

module.exports = { registerRecentFoldersIpc, loadRecent, addRecentFolder, MAX_RECENT }
