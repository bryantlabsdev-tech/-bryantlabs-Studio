const fs = require('fs')
const path = require('path')
const { app } = require('electron')

/** @type {Record<string, ProjectRuntimeSnapshot>} */
let cache = {}

function runtimeFile() {
  return path.join(app.getPath('userData'), 'project-runtime.json')
}

function load() {
  try {
    const raw = fs.readFileSync(runtimeFile(), 'utf8')
    const obj = JSON.parse(raw)
    if (obj && typeof obj === 'object') cache = obj
  } catch {
    cache = {}
  }
}

function save() {
  try {
    fs.mkdirSync(path.dirname(runtimeFile()), { recursive: true })
    fs.writeFileSync(runtimeFile(), JSON.stringify(cache, null, 2))
  } catch {
    /* ignore */
  }
}

/**
 * @typedef {object} ProjectRuntimeSnapshot
 * @property {string} projectId
 * @property {string | null} cwd
 * @property {number | null} port
 * @property {string | null} previewUrl
 * @property {number | null} pid
 * @property {boolean} previewReachable
 * @property {boolean} processAlive
 * @property {string} devServerStatus
 * @property {number | null} lastStartedAt
 * @property {number} updatedAt
 */

function updateProjectRuntime(projectId, patch) {
  if (!projectId) return
  const prev = cache[projectId] ?? { projectId }
  cache[projectId] = {
    ...prev,
    projectId,
    ...patch,
    updatedAt: Date.now(),
  }
  save()
}

function getProjectRuntime(projectId) {
  return projectId ? cache[projectId] ?? null : null
}

function clearPreviewUrl(projectId) {
  if (!projectId || !cache[projectId]) return
  cache[projectId].previewUrl = null
  cache[projectId].previewReachable = false
  cache[projectId].port = null
  cache[projectId].updatedAt = Date.now()
  save()
}

load()

module.exports = {
  updateProjectRuntime,
  getProjectRuntime,
  clearPreviewUrl,
  load,
}
