const { BrowserWindow } = require('electron')
const os = require('os')
const {
  createInteractiveTerminal,
  writeToSession,
  resizeSession,
  killSession,
  extractSubmittedLine,
} = require('./terminal.cjs')
const { getTerminalEnv } = require('./node-tools.cjs')
const { isDestructiveCommand } = require('./safety.cjs')
const { rewriteTerminalData, getTools } = require('./node-tools.cjs')
const { tlog } = require('./terminal-debug.cjs')

const DEFAULT_PROJECT_ID = '__default__'

/** @type {Map<string, TerminalEntry>} */
const terminals = new Map()

const MAX_BUFFER_CHARS = 120_000

/**
 * @typedef {object} TerminalEntry
 * @property {string} id
 * @property {string} projectId
 * @property {string} cwd
 * @property {boolean} linkedRepo
 * @property {ReturnType<createInteractiveTerminal>} session
 * @property {string} buffer
 * @property {boolean} exited
 * @property {number} exitCode
 * @property {number} createdAt
 */

function getAllWebContents() {
  return BrowserWindow.getAllWindows()
    .map((w) => w.webContents)
    .filter((wc) => !wc.isDestroyed())
}

function broadcast(channel, payload) {
  for (const wc of getAllWebContents()) {
    try {
      wc.send(channel, payload)
    } catch {
      /* ignore */
    }
  }
}

function isSessionAlive(entry) {
  if (!entry || entry.exited) return false
  const s = entry.session
  if (s.kind === 'pty' && s.ptyProcess) {
    try {
      return s.ptyProcess.pid != null
    } catch {
      return false
    }
  }
  if (s.child) {
    return s.child.exitCode === null && !s.child.killed
  }
  return false
}

function appendOutput(id, data) {
  const entry = terminals.get(id)
  if (!entry || !data) return
  entry.buffer = (entry.buffer + data).slice(-MAX_BUFFER_CHARS)
  broadcast('terminal:output', { id, data })
}

function entryToInfo(entry) {
  return {
    id: entry.id,
    cwd: entry.cwd,
    projectId: entry.projectId,
    alive: isSessionAlive(entry),
    exited: entry.exited,
    exitCode: entry.exitCode,
    createdAt: entry.createdAt,
    mode: entry.session.kind,
  }
}

function findAliveForProject(projectId) {
  for (const entry of terminals.values()) {
    if (entry.projectId === projectId && isSessionAlive(entry)) return entry
  }
  return null
}

function normalizeProjectId(projectId) {
  return projectId || DEFAULT_PROJECT_ID
}

async function createTerminal(projectId, cols, rows, getRepoPath) {
  const pid = normalizeProjectId(projectId)
  const linked = pid === DEFAULT_PROJECT_ID ? null : getRepoPath(pid)
  const cwd = linked || os.homedir()

  const reused = findAliveForProject(pid)
  if (reused) {
    return {
      ok: true,
      id: reused.id,
      cwd: reused.cwd,
      mode: reused.session.kind,
      usingHome: !reused.linkedRepo,
      reused: true,
    }
  }

  const env = await getTerminalEnv()
  const id = `term-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  const session = createInteractiveTerminal({
    cwd,
    cols: Math.max(cols || 80, 2),
    rows: Math.max(rows || 24, 2),
    onData: (data) => appendOutput(id, data),
    onExit: ({ exitCode }) => {
      const entry = terminals.get(id)
      if (entry) {
        entry.exited = true
        entry.exitCode = exitCode ?? 0
      }
      broadcast('terminal:exit', { id, exitCode })
    },
    env,
  })

  /** @type {TerminalEntry} */
  const entry = {
    id,
    projectId: pid,
    cwd,
    linkedRepo: !!linked,
    session,
    buffer: '',
    exited: false,
    exitCode: 0,
    createdAt: Date.now(),
  }
  terminals.set(id, entry)

  return {
    ok: true,
    id,
    cwd,
    mode: session.kind,
    usingHome: !linked,
    reused: false,
  }
}

function attachTerminal(id) {
  const entry = terminals.get(id)
  if (!entry) return { ok: false, error: 'Terminal not found' }
  return {
    ok: true,
    ...entryToInfo(entry),
    buffer: entry.buffer,
  }
}

function listTerminals(projectId) {
  const list = [...terminals.values()]
    .filter((t) => !projectId || t.projectId === projectId)
    .map(entryToInfo)
  return { ok: true, terminals: list }
}

async function writeTerminal(id, data, options = {}) {
  tlog('terminal:input received', { id, len: data?.length, preview: String(data).slice(0, 24) })
  const entry = terminals.get(id)
  if (!entry) {
    tlog('terminal:input reject', 'not found', id)
    return { ok: false, error: 'Terminal not found' }
  }
  if (entry.exited || !isSessionAlive(entry)) {
    tlog('terminal:input reject', 'session ended', id)
    return { ok: false, error: 'Terminal session has ended' }
  }

  const opts =
    typeof options === 'boolean'
      ? { confirmed: options, interactive: false }
      : {
          confirmed: !!options.confirmed,
          interactive: options.interactive !== false,
        }

  if (!opts.interactive) {
    if (!opts.confirmed && isDestructiveCommand(data)) {
      return { ok: false, requiresConfirmation: true, reason: 'Potentially destructive command' }
    }
    const tools = await getTools()
    const rewritten = rewriteTerminalData(data, tools)
    if (!rewritten.ok) {
      return { ok: false, error: rewritten.error, code: rewritten.code }
    }
    try {
      const wrote = writeToSession(entry.session, rewritten.data)
      if (!wrote.ok) return { ok: false, error: wrote.reason ?? 'Write failed' }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Write failed' }
    }
    return { ok: true }
  }

  const submitted = extractSubmittedLine(data)
  if (submitted && !opts.confirmed && isDestructiveCommand(submitted)) {
    return { ok: false, requiresConfirmation: true, reason: 'Potentially destructive command' }
  }

  try {
    const wrote = writeToSession(entry.session, data)
    if (!wrote.ok) {
      tlog('pty write fail', wrote.reason)
      return { ok: false, error: wrote.reason ?? 'Write failed' }
    }
    tlog('pty write ok', id)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Write failed'
    tlog('pty write exception', msg)
    return { ok: false, error: msg }
  }
  return { ok: true }
}

function resizeTerminal(id, cols, rows) {
  const entry = terminals.get(id)
  if (!entry || entry.exited || !isSessionAlive(entry)) return { ok: false }
  const c = Math.max(cols || 80, 2)
  const r = Math.max(rows || 24, 2)
  try {
    resizeSession(entry.session, c, r)
  } catch {
    return { ok: false }
  }
  return { ok: true }
}

function killTerminal(id) {
  const entry = terminals.get(id)
  if (!entry) return { ok: false }
  try {
    killSession(entry.session)
  } catch {
    /* ignore */
  }
  entry.exited = true
  terminals.delete(id)
  return { ok: true }
}

function cleanupAllTerminals() {
  for (const entry of terminals.values()) {
    try {
      killSession(entry.session)
    } catch {
      /* ignore */
    }
  }
  terminals.clear()
}

module.exports = {
  createTerminal,
  attachTerminal,
  listTerminals,
  writeTerminal,
  resizeTerminal,
  killTerminal,
  cleanupAllTerminals,
}
