const path = require('path')
const net = require('net')
const http = require('http')
const { BrowserWindow } = require('electron')
const {
  spawnViaLoginShell,
  getLoginShell,
  NPM_NOT_FOUND_MSG,
  runLoginShellCommand,
} = require('./node-tools.cjs')
const { isDevServerCommand, shouldInjectPort } = require('./dev-command-classify.cjs')
const { CHILD_PREVIEW_DEFAULT_PORT } = require('./dev-server-constants.cjs')
const {
  parseDevServerUrlFromLog,
  parseDevServerUrlFromText,
  parseDevServerUrlFromLogs,
  normalizePreviewUrl,
  isVitePortRetryLine,
} = require('./dev-server-url.cjs')
const {
  updateProjectRuntime,
  clearPreviewUrl,
} = require('./project-runtime.cjs')

/** @type {Map<string, DevServerSession>} */
const servers = new Map()

/** @type {Map<string, DevServerLogEntry[]>} */
const logsByProject = new Map()

const MAX_LOG_LINES = 500
const HEALTH_INTERVAL_MS = 3500
const PROBE_TIMEOUT_MS = 2500

/** @type {ReturnType<typeof setInterval> | null} */
let healthTimer = null

/**
 * @typedef {object} DevServerLogEntry
 * @property {number} ts
 * @property {string} line
 * @property {string | null} projectId
 */

/**
 * @typedef {object} DevServerSession
 * @property {string} projectId
 * @property {string} cwd
 * @property {string} command
 * @property {import('child_process').ChildProcess | null} child
 * @property {'stopped'|'starting'|'running'|'error'} status
 * @property {number | null} port
 * @property {string | null} previewUrl
 * @property {number | null} pid
 * @property {number} startedAt
 * @property {boolean} previewReachable
 * @property {number} lastHealthAt
 */

function pathsEqual(a, b) {
  if (!a || !b) return false
  try {
    return path.resolve(a) === path.resolve(b)
  } catch {
    return a === b
  }
}

function isAlive(session) {
  if (!session?.child) return false
  return session.child.exitCode === null && !session.child.killed
}

function parsePortFromUrl(url) {
  if (!url) return null
  const m = String(url).match(/:(\d{2,5})\/?/)
  return m ? parseInt(m[1], 10) : null
}

function defaultPortForCommand(command) {
  const c = (command || '').toLowerCase()
  if (c.includes('next')) return 3000
  return CHILD_PREVIEW_DEFAULT_PORT
}

function parsePortFromCommand(command) {
  const m = command.match(/(?:--port|-p)\s+(\d{2,5})/i)
  if (m) return parseInt(m[1], 10)
  return null
}

function stripPortArgs(command) {
  return String(command)
    .replace(/\s+--\s+--port\s+\d+/g, '')
    .replace(/\s+--\s+.*$/s, '')
    .replace(/\s+--port\s+\d+/g, '')
    .replace(/\s+-p\s+\d+/g, '')
    .trim()
}

function injectPortIntoCommand(command, port) {
  const c = command.trim()
  if (!shouldInjectPort(c)) return c

  if (/next\s+dev/i.test(c) || /\bnext\s+dev\b/i.test(c)) {
    const base = stripPortArgs(c)
    if (/-p\s+\d+/.test(c)) return base.replace(/-p\s+\d+/, `-p ${port}`)
    return `${base} -p ${port}`
  }

  if (/npm\s+run\s+\S+/.test(c)) {
    const base = stripPortArgs(c)
    return `${base} -- --port ${port}`
  }
  if (/pnpm\s+run\s+\S+/.test(c)) {
    const base = stripPortArgs(c)
    return `${base} -- --port ${port}`
  }
  if (/yarn\s+(dev|start)\b/.test(c)) {
    const base = stripPortArgs(c)
    return `${base} --port ${port}`
  }
  if (/^vite\b/.test(c) || /\bvite\b/.test(c)) {
    const base = stripPortArgs(c)
    return `${base} --port ${port}`
  }
  const base = stripPortArgs(c)
  return `${base} -- --port ${port}`
}

function syncUrlFromRecentLogs(session) {
  const entries = getProjectLogs(session.projectId)
  const lines = entries.map((e) => e.line)
  const url = parseDevServerUrlFromLogs(lines)
  if (url) applyRuntimePreviewUrl(session, url, 'log-history')
  return !!url
}

/**
 * Apply runtime URL from Vite stdout (never trust injected port alone).
 * @param {DevServerSession} session
 * @param {string} rawUrl
 * @param {string} [source]
 */
function clearRuntimePreviewUrl(session, reason) {
  if (!session.previewUrl && !session.previewReachable) return
  const prev = session.previewUrl
  session.previewUrl = null
  session.previewReachable = false
  session._awaitingFinalUrl = true
  pushDevLog(`[Preview URL cleared] ${reason}${prev ? ` (was ${prev})` : ''}`, session.projectId, null)
  updateProjectRuntime(session.projectId, {
    cwd: session.cwd,
    port: session.port,
    previewUrl: null,
    pid: session.pid,
    previewReachable: false,
    processAlive: isAlive(session),
    devServerStatus: session.status,
    lastStartedAt: session.startedAt,
  })
  broadcastDevStatus(session.projectId)
}

function applyRuntimePreviewUrl(session, rawUrl, source = 'log') {
  const url = normalizePreviewUrl(rawUrl)
  if (!url) return false
  const prev = session.previewUrl
  if (prev === url && session.previewReachable) return false

  session._awaitingFinalUrl = false
  session.previewUrl = url
  session.port = parsePortFromUrl(url) ?? session.port
  session.previewReachable = false
  session.status = 'running'

  console.log('[Vite detected URL]', rawUrl, '→', url, `(${source})`)
  pushDevLog(`[Vite detected URL] ${rawUrl} → ${url}`, session.projectId, null)
  pushDevLog(`[Preview URL updated] ${prev ?? '(pending)'} → ${url}`, session.projectId, null)

  updateProjectRuntime(session.projectId, {
    cwd: session.cwd,
    port: session.port,
    previewUrl: session.previewUrl,
    pid: session.pid,
    previewReachable: session.previewReachable,
    processAlive: isAlive(session),
    devServerStatus: session.status,
    lastStartedAt: session.startedAt,
  })
  broadcastDevStatus(session.projectId)

  void probePreviewUrl(url).then((ok) => {
    pushDevLog(
      `[Health check target] ${url} → ${ok ? 'reachable' : 'waiting'}`,
      session.projectId,
      null
    )
    session.previewReachable = ok
    if (ok) session.status = 'running'
    updateProjectRuntime(session.projectId, {
      cwd: session.cwd,
      port: session.port,
      previewUrl: session.previewUrl,
      pid: session.pid,
      previewReachable: session.previewReachable,
      processAlive: isAlive(session),
      devServerStatus: session.status,
      lastStartedAt: session.startedAt,
    })
    broadcastDevStatus(session.projectId)
  })
  return true
}

function processDevServerStream(session, chunk, { stderr = false } = {}) {
  const bufKey = stderr ? '_stderrBuf' : '_stdoutBuf'
  if (!session[bufKey]) session[bufKey] = ''
  session[bufKey] += chunk

  const parts = session[bufKey].split(/\r?\n/)
  session[bufKey] = parts.pop() ?? ''

  for (const line of parts) {
    if (!line.trim()) continue
    pushDevLog(stderr ? `[stderr] ${line}` : line, session.projectId, null)
    if (isVitePortRetryLine(line)) {
      clearRuntimePreviewUrl(session, 'Vite switching ports — waiting for final Local URL')
      continue
    }
    const url = parseDevServerUrlFromLog(line)
    if (url) applyRuntimePreviewUrl(session, url, stderr ? 'stderr' : 'stdout')
  }

  if (!session._awaitingFinalUrl) {
    const pending = session[bufKey]
    if (pending.trim()) {
      if (isVitePortRetryLine(pending)) {
        clearRuntimePreviewUrl(session, 'Vite switching ports — waiting for final Local URL')
      } else {
        const fromPending = parseDevServerUrlFromText(pending)
        if (fromPending) applyRuntimePreviewUrl(session, fromPending, 'partial-line')
      }
    }
  }
}

function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.once('error', () => resolve(false))
    srv.once('listening', () => srv.close(() => resolve(true)))
    srv.listen(port, '127.0.0.1')
  })
}

async function pickAvailablePort(preferred) {
  let port = preferred
  for (let i = 0; i < 30; i++) {
    if (await portFree(port)) return port
    port++
  }
  return preferred
}

function collectUsedPorts() {
  const used = new Set()
  for (const s of servers.values()) {
    if (isAlive(s) && s.port) used.add(s.port)
  }
  return used
}

function getAllWebContents() {
  return BrowserWindow.getAllWindows()
    .map((w) => w.webContents)
    .filter((wc) => !wc.isDestroyed())
}

function getProjectLogs(projectId) {
  if (!projectId) return []
  return logsByProject.get(projectId) ?? []
}

function pushDevLog(line, projectId, _eventSender) {
  const entry = { ts: Date.now(), line, projectId }
  const list = logsByProject.get(projectId) ?? []
  list.push(entry)
  if (list.length > MAX_LOG_LINES) list.shift()
  logsByProject.set(projectId, list)

  for (const wc of getAllWebContents()) {
    wc.send('dev-server:log', entry)
  }
}

function broadcastDevStatus(focusProjectId) {
  const payload = getStatusPayload(focusProjectId)
  for (const wc of getAllWebContents()) {
    wc.send('dev-server:status', payload)
  }
}

function probePreviewUrl(url) {
  if (!url || !/^https?:\/\//i.test(url)) return Promise.resolve(false)
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: PROBE_TIMEOUT_MS }, (res) => {
      res.resume()
      resolve(res.statusCode != null && res.statusCode < 500)
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

function syncSessionReality(session) {
  const processAlive = isAlive(session)
  if (!processAlive) {
    if (session.child) {
      /* child reference stale */
    }
    session.child = null
    session.pid = null
    if (session.status === 'running' || session.status === 'starting') {
      session.status = 'stopped'
    }
  } else {
    session.pid = session.child?.pid ?? session.pid
    if (session.status === 'stopped') session.status = 'running'
  }
  return processAlive
}

async function runHealthPass() {
  for (const session of servers.values()) {
    syncSessionReality(session)
    if (isAlive(session) && !session.previewUrl) {
      syncUrlFromRecentLogs(session)
    }
    let url = session.previewUrl
    if (!url) {
      session.previewReachable = false
      session.lastHealthAt = Date.now()
      continue
    }
    if (isAlive(session) && !session.previewReachable) {
      syncUrlFromRecentLogs(session)
      if (session.previewUrl && session.previewUrl !== url) {
        url = session.previewUrl
      }
    }
    const reachable = await probePreviewUrl(url)
    const was = session.previewReachable
    session.previewReachable = reachable
    session.lastHealthAt = Date.now()
    if (reachable && !was) {
      session.status = 'running'
    }
    if (!reachable && isAlive(session) && session.status === 'running') {
      /* process up but HTTP not ready yet — keep starting/running */
    }
    if (!reachable && !isAlive(session)) {
      session.status = 'stopped'
      if (session.previewUrl) {
        session.previewUrl = null
        session.port = null
        clearPreviewUrl(session.projectId)
      }
    }

    updateProjectRuntime(session.projectId, {
      cwd: session.cwd,
      port: session.port,
      previewUrl: session.previewUrl,
      pid: session.pid,
      previewReachable: session.previewReachable,
      processAlive: isAlive(session),
      devServerStatus: session.status,
      lastStartedAt: session.startedAt,
    })
  }
  broadcastDevStatus(null)
}

function ensureHealthMonitor() {
  if (healthTimer) return
  healthTimer = setInterval(() => {
    void runHealthPass()
  }, HEALTH_INTERVAL_MS)
}

function sessionToInfo(session) {
  const processAlive = isAlive(session)
  return {
    projectId: session.projectId,
    cwd: session.cwd,
    command: session.command,
    status: session.status,
    port: session.port,
    previewUrl: session.previewUrl,
    pid: session.pid,
    startedAt: session.startedAt,
    alive: processAlive,
    processAlive,
    previewReachable: !!session.previewReachable,
    lastHealthAt: session.lastHealthAt ?? 0,
  }
}

function getStatusPayload(focusProjectId) {
  for (const s of servers.values()) syncSessionReality(s)

  const list = [...servers.values()].map(sessionToInfo)
  let focus = focusProjectId ? servers.get(focusProjectId) ?? null : null

  if (!focus && focusProjectId) {
    for (const s of servers.values()) {
      if (s.projectId === focusProjectId) {
        focus = s
        break
      }
    }
  }

  const status = focus
    ? focus.previewReachable
      ? 'running'
      : focus.status === 'starting'
        ? 'starting'
        : isAlive(focus)
          ? 'running'
          : focus.status
    : 'stopped'

  const logs = focusProjectId
    ? getProjectLogs(focusProjectId).slice(-200)
    : [...logsByProject.values()].flat().slice(-200)

  const sessionInfo = focus ? sessionToInfo(focus) : null

  if (focusProjectId && sessionInfo) {
    updateProjectRuntime(focusProjectId, {
      cwd: sessionInfo.cwd,
      port: sessionInfo.port,
      previewUrl: sessionInfo.previewUrl,
      pid: sessionInfo.pid,
      previewReachable: sessionInfo.previewReachable,
      processAlive: sessionInfo.processAlive,
      devServerStatus: sessionInfo.status,
      lastStartedAt: sessionInfo.startedAt,
    })
  }

  return {
    status,
    logs,
    session: sessionInfo,
    servers: list,
  }
}

function findReusableSession(projectId, cwd) {
  const byId = servers.get(projectId)
  if (byId && isAlive(byId)) return byId

  for (const s of servers.values()) {
    if (isAlive(s) && pathsEqual(s.cwd, cwd)) return s
  }
  return null
}

function attachSessionHandlers(session, onSpawn) {
  const { child, projectId } = session
  if (!child) return

  child.stdout?.on('data', (buf) => {
    const text = buf.toString()
    processDevServerStream(session, text, { stderr: false })
    if (text.includes('Local:') || text.includes('ready')) {
      session.status = 'running'
      broadcastDevStatus(projectId)
    }
  })

  child.stderr?.on('data', (buf) => {
    processDevServerStream(session, buf.toString(), { stderr: true })
    broadcastDevStatus(projectId)
  })

  child.on('spawn', () => {
    session.status = 'running'
    session.pid = child.pid ?? null
    broadcastDevStatus(projectId)
    onSpawn?.()
  })

  child.on('error', (err) => {
    session.status = 'error'
    session.previewReachable = false
    pushDevLog(err.message ?? NPM_NOT_FOUND_MSG, projectId, null)
    broadcastDevStatus(projectId)
  })

  child.on('close', (code) => {
    pushDevLog(`Dev server exited (code ${code ?? '?'})`, projectId, null)
    session.child = null
    session.status = 'stopped'
    session.pid = null
    session.previewReachable = false
    session.previewUrl = null
    session.port = null
    clearPreviewUrl(projectId)
    broadcastDevStatus(projectId)
  })
}

async function spawnDetachedDevServer(command, cwd, env) {
  const trimmed = (command ?? '').trim()
  if (!trimmed) {
    return { ok: false, error: 'Empty dev server command', code: 'EMPTY' }
  }

  const shell = getLoginShell()
  const child = await spawnViaLoginShell(trimmed, {
    cwd,
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  if (!child) {
    return { ok: false, error: NPM_NOT_FOUND_MSG, code: 'SPAWN_ERROR' }
  }

  return { ok: true, child, command: `${shell} -lc "${trimmed}"` }
}

/** One-off command (install, build, test) — logs to Dev Logs, no dev-server session. */
async function runProjectCommand(_event, projectId, cwd, command) {
  const trimmed = (command ?? '').trim()
  if (!trimmed) {
    return { ok: false, error: 'Empty command', code: 'EMPTY' }
  }
  if (isDevServerCommand(trimmed)) {
    return {
      ok: false,
      error: 'Use Start for dev server commands (npm run dev, vite, next dev).',
      code: 'USE_START',
    }
  }

  const shell = getLoginShell()
  pushDevLog(`Running command: ${shell} -lc "${trimmed}" in ${cwd}`, projectId, null)

  const result = await runLoginShellCommand(trimmed, { cwd, timeoutMs: 600_000 })
  const lines = (result.output ?? '').split('\n')
  for (const line of lines) {
    if (line.trim()) pushDevLog(line, projectId, null)
  }
  if (result.ok) {
    pushDevLog('Command finished successfully', projectId, null)
  } else {
    pushDevLog(`Command failed: ${result.error ?? 'unknown error'}`, projectId, null)
  }
  return {
    ok: !!result.ok,
    command: trimmed,
    output: result.output ?? '',
    error: result.error,
    code: result.code,
  }
}

async function launchDevServerProcess(event, projectId, cwd, command, { restarted = false, forceNewPort = false } = {}) {
  ensureHealthMonitor()

  const trimmed = (command ?? '').trim()
  if (!trimmed) {
    return { ok: false, error: 'Empty dev server command', code: 'EMPTY' }
  }
  if (!isDevServerCommand(trimmed)) {
    return {
      ok: false,
      error:
        'Not a dev server command. Use Run for npm install, build, test, and git commands.',
      code: 'NOT_DEV_SERVER',
    }
  }

  const reusable = findReusableSession(projectId, cwd)
  if (reusable && isAlive(reusable) && !forceNewPort) {
    reusable.projectId = projectId
    servers.set(projectId, reusable)
    reusable.status = 'running'
    void probePreviewUrl(reusable.previewUrl).then((ok) => {
      reusable.previewReachable = ok
      broadcastDevStatus(projectId)
    })
    return {
      ok: true,
      reused: true,
      warning: 'Reusing existing dev server for this project folder',
      cwd: reusable.cwd,
      command: reusable.command,
      previewUrl: reusable.previewUrl,
      port: reusable.port,
      pid: reusable.pid,
      alternatePortAssigned: false,
    }
  }

  let finalCommand = trimmed
  const usedPorts = collectUsedPorts()
  let preferred = parsePortFromCommand(trimmed) ?? defaultPortForCommand(trimmed)
  const initialPreferred = preferred
  let alternatePortAssigned = false

  const portBlockedByUs = usedPorts.has(preferred)
  const portBlockedOnHost = !(await portFree(preferred))
  if (portBlockedByUs || portBlockedOnHost || forceNewPort) {
    while (usedPorts.has(preferred) || !(await portFree(preferred))) {
      preferred++
      alternatePortAssigned = true
    }
    if (preferred !== initialPreferred) {
      alternatePortAssigned = true
      finalCommand = injectPortIntoCommand(trimmed, preferred)
    }
  }

  const port = parsePortFromCommand(finalCommand) ?? preferred

  /** @type {DevServerSession} */
  const session = {
    projectId,
    cwd,
    command: finalCommand,
    child: null,
    status: 'starting',
    port,
    /** Set from Vite stdout — do not trust injected port alone */
    previewUrl: null,
    pid: null,
    startedAt: Date.now(),
    previewReachable: false,
    lastHealthAt: 0,
  }

  const hadOther =
    alternatePortAssigned ||
    [...servers.values()].some((s) => isAlive(s) && s.projectId !== projectId)
  if (hadOther) session._warnOther = true

  const spawned = await spawnDetachedDevServer(finalCommand, cwd)
  if (!spawned.ok) {
    session.status = 'error'
    servers.set(projectId, session)
    broadcastDevStatus(projectId)
    return { ok: false, error: spawned.error, code: spawned.code }
  }

  const rewrittenCmd = spawned.command
  session.command = rewrittenCmd
  session.child = spawned.child

  const finishStart = () => {
    servers.set(projectId, session)
    const label = restarted ? 'Dev server restarted' : 'Dev server started'
    pushDevLog(`${label}: ${rewrittenCmd} in ${cwd}`, projectId, null)
    pushDevLog(`[Dev server command] ${session.command}`, projectId, null)
    if (session._warnOther) {
      pushDevLog(
        `[info] Another dev server was already running — started this project on port ${port}`,
        projectId,
        null
      )
    }
    if (session.previewUrl) {
      void probePreviewUrl(session.previewUrl).then((ok) => {
        session.previewReachable = ok
        broadcastDevStatus(projectId)
      })
    }
    return {
      ok: true,
      cwd,
      command: rewrittenCmd,
      port,
      previewUrl: session.previewUrl,
      warning: session._warnOther
        ? alternatePortAssigned
          ? `Using alternate port ${port}`
          : `Started on port ${port} (another project's server is still running)`
        : undefined,
      alternatePort: session._warnOther,
      alternatePortAssigned,
    }
  }

  if (!spawned.child) {
    return { ok: false, error: NPM_NOT_FOUND_MSG, code: 'TOOLS_NOT_FOUND' }
  }

  return new Promise((resolve) => {
    let settled = false
    const once = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    attachSessionHandlers(session, () => once(finishStart()))
    if (spawned.child.pid) {
      session.status = 'running'
      session.pid = spawned.child.pid
      once(finishStart())
    }
  })
}

async function stopDevServer(projectId, _eventSender) {
  if (projectId) {
    const session = servers.get(projectId)
    if (session?.child && isAlive(session)) {
      try {
        session.child.kill('SIGTERM')
      } catch {
        /* ignore */
      }
      setTimeout(() => {
        try {
          if (session.child && isAlive(session)) session.child.kill('SIGKILL')
        } catch {
          /* ignore */
        }
      }, 3000)
    }
    servers.delete(projectId)
    pushDevLog('Dev server stopped', projectId, null)
    broadcastDevStatus(projectId)
    return { ok: true }
  }

  for (const [id, session] of servers) {
    if (session.child && isAlive(session)) {
      try {
        session.child.kill('SIGTERM')
      } catch {
        /* ignore */
      }
    }
    servers.delete(id)
  }
  pushDevLog('All dev servers stopped', null, null)
  broadcastDevStatus(null)
  return { ok: true }
}

async function restartDevServer(event, projectId, cwd, command) {
  const existing = servers.get(projectId)
  if (existing?.child && isAlive(existing)) {
    try {
      existing.child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
  }
  servers.delete(projectId)
  await new Promise((r) => setTimeout(r, 600))
  return launchDevServerProcess(event, projectId, cwd, command, { restarted: true })
}

function cleanupAllDevServers() {
  if (healthTimer) {
    clearInterval(healthTimer)
    healthTimer = null
  }
  for (const session of servers.values()) {
    try {
      if (session.child && isAlive(session)) session.child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
  }
  servers.clear()
}

module.exports = {
  launchDevServerProcess,
  runProjectCommand,
  stopDevServer,
  restartDevServer,
  getStatusPayload,
  cleanupAllDevServers,
  logsByProject,
  probePreviewUrl,
  isDevServerCommand,
}
