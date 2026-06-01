const fs = require('fs')
const path = require('path')

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.next',
  'build',
  'coverage',
  '.turbo',
  '.cache',
  'out',
  'release',
])

const INDEXABLE_EXT = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'json',
  'md',
  'mdx',
  'css',
  'scss',
  'html',
  'yml',
  'yaml',
  'toml',
  'svg',
  'txt',
  'env',
])

const MAX_FILE_BYTES = 120_000
const MAX_CONTENT_CHARS = 48_000
const MAX_FILES = 6000

function getExt(name) {
  const i = name.lastIndexOf('.')
  return i <= 0 ? '' : name.slice(i + 1).toLowerCase()
}

function shouldIgnore(rel) {
  const parts = rel.split(/[/\\]/)
  for (const p of parts) {
    if (IGNORED_DIRS.has(p)) return true
  }
  const base = parts[parts.length - 1]
  if (base === 'package-lock.json' || base === 'yarn.lock' || base === 'pnpm-lock.yaml') {
    return true
  }
  const ext = getExt(base)
  if (ext && !INDEXABLE_EXT.has(ext)) return true
  return false
}

function readText(full) {
  try {
    const stat = fs.statSync(full)
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return ''
    const text = fs.readFileSync(full, 'utf8')
    if (text.includes('\0')) return ''
    return text.length > MAX_CONTENT_CHARS ? text.slice(0, MAX_CONTENT_CHARS) : text
  } catch {
    return ''
  }
}

function walkDirPathsOnly(root, prefix, results) {
  if (results.length >= MAX_FILES) return
  let entries
  try {
    entries = fs.readdirSync(path.join(root, prefix), { withFileTypes: true })
  } catch {
    return
  }
  for (const ent of entries) {
    if (results.length >= MAX_FILES) break
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name
    if (shouldIgnore(rel)) continue
    if (ent.isDirectory()) {
      walkDirPathsOnly(root, rel, results)
    } else if (ent.isFile()) {
      results.push(rel.replace(/\\/g, '/'))
    }
  }
}

function listRepoPathsOnDisk(root) {
  const results = []
  walkDirPathsOnly(root, '', results)
  return results
}

function walkDir(root, prefix, projectId, results, onProgress) {
  if (results.length >= MAX_FILES) return
  let entries
  try {
    entries = fs.readdirSync(path.join(root, prefix), { withFileTypes: true })
  } catch {
    return
  }
  for (const ent of entries) {
    if (results.length >= MAX_FILES) break
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name
    if (shouldIgnore(rel)) continue
    if (ent.isDirectory()) {
      walkDir(root, rel, projectId, results, onProgress)
    } else if (ent.isFile()) {
      const full = path.join(root, rel)
      const content = readText(full)
      results.push({
        projectId,
        path: rel.replace(/\\/g, '/'),
        name: ent.name,
        extension: getExt(ent.name),
        size: fs.statSync(full).size,
        content,
        indexedAt: Date.now(),
      })
      if (onProgress) onProgress(results.length)
    }
  }
}

function scanRepoOnDisk(projectId, root, onProgress) {
  const results = []
  walkDir(root, '', projectId, results, onProgress)
  return results
}

function registerRepoListPathsHandler(ipcMain, getRepoPath) {
  if (typeof ipcMain.removeHandler === 'function') {
    ipcMain.removeHandler('repo:list-paths')
  }
  ipcMain.handle('repo:list-paths', async (_e, projectId) => {
    if (!projectId) {
      return { ok: false, error: 'Missing projectId' }
    }
    const root = getRepoPath(projectId)
    if (!root) {
      return { ok: false, error: 'No repo folder linked. Select a repository folder first.' }
    }
    if (!fs.existsSync(root)) {
      return { ok: false, error: `Folder not found: ${root}` }
    }
    const stat = fs.statSync(root)
    if (!stat.isDirectory()) {
      return { ok: false, error: 'Linked path is not a directory' }
    }
    const paths = listRepoPathsOnDisk(root)
    return { ok: true, paths, folderName: path.basename(root) }
  })
}

function registerRepoScanIpc(ipcMain, getRepoPath) {
  if (typeof ipcMain.removeHandler === 'function') {
    ipcMain.removeHandler('repo:scan-disk')
  }
  ipcMain.handle('repo:scan-disk', async (_e, projectId) => {
    const root = getRepoPath(projectId)
    if (!root) return { ok: false, error: 'No repo folder linked' }
    if (!fs.existsSync(root)) return { ok: false, error: 'Folder not found' }
    const files = scanRepoOnDisk(projectId, root)
    return { ok: true, files, folderName: path.basename(root) }
  })

  registerRepoListPathsHandler(ipcMain, getRepoPath)
}

module.exports = {
  registerRepoScanIpc,
  registerRepoListPathsHandler,
  scanRepoOnDisk,
  listRepoPathsOnDisk,
}
