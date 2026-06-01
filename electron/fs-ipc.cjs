const path = require('path')
const fs = require('fs')
const { app, shell } = require('electron')

function resolveSafePath(root, relativePath) {
  if (!root || !relativePath) return null
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\//, '')
  if (normalized.includes('..')) return null
  const full = path.join(root, normalized)
  const resolved = path.resolve(full)
  const rootResolved = path.resolve(root)
  if (!resolved.startsWith(rootResolved + path.sep) && resolved !== rootResolved) {
    return null
  }
  return { full, relative: normalized }
}

function backupDir() {
  return path.join(app.getPath('userData'), 'file-backups')
}

function createBackup(projectId, relativePath, content) {
  const dir = path.join(backupDir(), projectId)
  fs.mkdirSync(dir, { recursive: true })
  const safe = relativePath.replace(/[/\\]/g, '__')
  const file = path.join(dir, `${safe}.${Date.now()}.bak`)
  fs.writeFileSync(file, content, 'utf8')
  return file
}

function registerFsIpc(ipcMain, getRepoPath) {
  ipcMain.handle('fs:read-file', async (_e, projectId, relativePath) => {
    const root = getRepoPath(projectId)
    if (!root) return { ok: false, error: 'No repo folder linked' }
    const resolved = resolveSafePath(root, relativePath)
    if (!resolved) return { ok: false, error: 'Invalid path' }
    if (!fs.existsSync(resolved.full)) return { ok: false, error: 'File not found' }
    const content = fs.readFileSync(resolved.full, 'utf8')
    return { ok: true, content, path: resolved.relative }
  })

  ipcMain.handle('fs:write-file', async (_e, projectId, relativePath, content) => {
    const root = getRepoPath(projectId)
    if (!root) return { ok: false, error: 'No repo folder linked' }
    const resolved = resolveSafePath(root, relativePath)
    if (!resolved) return { ok: false, error: 'Invalid path' }
    if (fs.existsSync(resolved.full)) {
      const before = fs.readFileSync(resolved.full, 'utf8')
      createBackup(projectId, resolved.relative, before)
    }
    fs.mkdirSync(path.dirname(resolved.full), { recursive: true })
    fs.writeFileSync(resolved.full, content, 'utf8')
    return { ok: true, path: resolved.relative }
  })

  ipcMain.handle('fs:reveal-in-finder', async (_e, projectId, relativePath) => {
    const root = getRepoPath(projectId)
    if (!root) return { ok: false }
    const resolved = resolveSafePath(root, relativePath)
    if (!resolved) return { ok: false }
    shell.showItemInFolder(resolved.full)
    return { ok: true }
  })

  ipcMain.handle('fs:delete-file', async (_e, projectId, relativePath) => {
    const root = getRepoPath(projectId)
    if (!root) return { ok: false, error: 'No repo folder linked' }
    const resolved = resolveSafePath(root, relativePath)
    if (!resolved) return { ok: false, error: 'Invalid path' }
    if (!fs.existsSync(resolved.full)) return { ok: true }
    if (fs.existsSync(resolved.full)) {
      const before = fs.readFileSync(resolved.full, 'utf8')
      createBackup(projectId, resolved.relative, before)
    }
    fs.unlinkSync(resolved.full)
    return { ok: true }
  })

  ipcMain.handle('fs:file-exists', async (_e, projectId, relativePath) => {
    const root = getRepoPath(projectId)
    if (!root) return { exists: false }
    const resolved = resolveSafePath(root, relativePath)
    if (!resolved) return { exists: false }
    return { exists: fs.existsSync(resolved.full) }
  })

  ipcMain.handle('fs:read-absolute', async (_e, absolutePath) => {
    if (!absolutePath || typeof absolutePath !== 'string') {
      return { ok: false, error: 'Invalid path' }
    }
    const resolved = path.resolve(absolutePath)
    if (!fs.existsSync(resolved)) return { ok: false, error: 'File not found' }
    const stat = fs.statSync(resolved)
    if (!stat.isFile()) return { ok: false, error: 'Not a file' }
    const content = fs.readFileSync(resolved, 'utf8')
    return { ok: true, content, path: resolved }
  })

  ipcMain.handle('fs:write-absolute', async (_e, absolutePath, content) => {
    if (!absolutePath || typeof absolutePath !== 'string') {
      return { ok: false, error: 'Invalid path' }
    }
    const resolved = path.resolve(absolutePath)
    if (!fs.existsSync(resolved)) return { ok: false, error: 'File not found' }
    const stat = fs.statSync(resolved)
    if (!stat.isFile()) return { ok: false, error: 'Not a file' }
    const before = fs.readFileSync(resolved, 'utf8')
    createBackup('standalone', resolved, before)
    fs.writeFileSync(resolved, content, 'utf8')
    return { ok: true, path: resolved }
  })
}

module.exports = { registerFsIpc, resolveSafePath }
