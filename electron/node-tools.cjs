const fs = require('fs')
const path = require('path')
const os = require('os')
const { spawn } = require('child_process')

const NPM_NOT_FOUND_MSG =
  'Node/npm could not be found. Install Node.js or set npm path in Settings.'

const COMMON_PATHS = {
  node: ['/usr/local/bin/node', '/opt/homebrew/bin/node'],
  npm: ['/usr/local/bin/npm', '/opt/homebrew/bin/npm'],
  npx: ['/usr/local/bin/npx', '/opt/homebrew/bin/npx'],
}

/** @type {{ node: string, npm: string, npx: string }} */
let overrides = { node: '', npm: '', npx: '' }

/** @type {Promise<object> | null} */
let detectPromise = null

function overridesFile() {
  const { app } = require('electron')
  return path.join(app.getPath('userData'), 'node-tools-overrides.json')
}

function loadOverridesFromDisk() {
  try {
    const raw = fs.readFileSync(overridesFile(), 'utf8')
    const obj = JSON.parse(raw)
    overrides = {
      node: typeof obj.node === 'string' ? obj.node : '',
      npm: typeof obj.npm === 'string' ? obj.npm : '',
      npx: typeof obj.npx === 'string' ? obj.npx : '',
    }
  } catch {
    overrides = { node: '', npm: '', npx: '' }
  }
}

function saveOverridesToDisk() {
  const { app } = require('electron')
  const file = overridesFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(overrides, null, 2))
}

function isExecutable(filePath) {
  if (!filePath || typeof filePath !== 'string') return false
  try {
    if (!fs.existsSync(filePath)) return false
    const st = fs.statSync(filePath)
    if (!st.isFile()) return false
    fs.accessSync(filePath, fs.constants.X_OK)
    return true
  } catch {
    try {
      return fs.statSync(filePath).isFile()
    } catch {
      return false
    }
  }
}

function whichViaLoginShell(bin) {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      resolve(null)
      return
    }
    const shell = process.env.SHELL || '/bin/zsh'
    const child = spawn(shell, ['-lc', `command -v ${bin} 2>/dev/null || which ${bin}`], {
      env: buildSpawnEnv({ node: null, npm: null, npx: null }),
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    let out = ''
    child.stdout?.on('data', (b) => {
      out += b.toString()
    })
    child.on('close', (code) => {
      const p = out.trim().split('\n').pop()?.trim()
      if (code === 0 && p && isExecutable(p)) resolve(p)
      else resolve(null)
    })
    child.on('error', () => resolve(null))
  })
}

async function resolveBinary(name) {
  const override = overrides[name]
  if (override && isExecutable(override)) {
    return { path: override, source: 'override' }
  }

  for (const p of COMMON_PATHS[name] || []) {
    if (isExecutable(p)) return { path: p, source: 'common' }
  }

  const fromShell = await whichViaLoginShell(name)
  if (fromShell) return { path: fromShell, source: 'shell' }

  return { path: null, source: 'missing' }
}

async function runDetect() {
  loadOverridesFromDisk()
  const [nodeR, npmR, npxR] = await Promise.all([
    resolveBinary('node'),
    resolveBinary('npm'),
    resolveBinary('npx'),
  ])

  const node = nodeR.path
  const npm = npmR.path
  const npx = npxR.path

  let status = 'missing'
  if (npm && node) status = 'ready'
  else if (npm || node) status = 'partial'

  return {
    node,
    npm,
    npx,
    status,
    detectedAt: Date.now(),
    sources: {
      node: nodeR.source,
      npm: npmR.source,
      npx: npxR.source,
    },
    overrides: { ...overrides },
  }
}

function getTools(force = false) {
  if (force) {
    detectPromise = runDetect()
    return detectPromise
  }
  if (!detectPromise) detectPromise = runDetect()
  return detectPromise
}

function setOverrides(next) {
  overrides = {
    node: typeof next?.node === 'string' ? next.node.trim() : overrides.node,
    npm: typeof next?.npm === 'string' ? next.npm.trim() : overrides.npm,
    npx: typeof next?.npx === 'string' ? next.npx.trim() : overrides.npx,
  }
  saveOverridesToDisk()
  detectPromise = null
  return getTools(true)
}

/** PATH dirs prepended for Electron spawns (GUI apps lack shell profile PATH). */
function getLoginPathDirs(tools) {
  const home = os.homedir()
  const dirs = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(home, '.npm-global/bin'),
    path.join(home, '.nvm/versions/node/current/bin'),
    path.join(home, '.volta/bin'),
    path.join(home, '.local/bin'),
  ]
  for (const p of [tools?.node, tools?.npm, tools?.npx]) {
    if (p) dirs.push(path.dirname(p))
  }
  return dirs
}

function buildShellPath(tools, baseEnv = process.env) {
  const pathKey = process.platform === 'win32' ? 'Path' : 'PATH'
  const existing = (baseEnv[pathKey] || baseEnv.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)
  const seen = new Set()
  const ordered = []
  for (const d of [...getLoginPathDirs(tools), ...existing]) {
    if (!d || seen.has(d)) continue
    seen.add(d)
    ordered.push(d)
  }
  return ordered.join(path.delimiter)
}

function getLoginShell() {
  if (process.platform === 'win32') return process.env.ComSpec || 'cmd.exe'
  return process.env.SHELL || '/bin/zsh'
}

function buildSpawnEnv(tools, extraEnv = {}) {
  const base = { ...process.env, ...extraEnv }
  const pathKey = process.platform === 'win32' ? 'Path' : 'PATH'
  return {
    ...base,
    HOME: base.HOME || os.homedir(),
    USER: base.USER || os.userInfo().username,
    SHELL: base.SHELL || getLoginShell(),
    [pathKey]: buildShellPath(tools, base),
    FORCE_COLOR: '1',
  }
}

function getEnhancedEnv(tools, baseEnv = process.env) {
  return buildSpawnEnv(tools, baseEnv)
}

/** Prefix PATH inside zsh -lc so login profile cannot hide Homebrew/npm. */
function wrapCommandForLoginShell(command, tools) {
  const trimmed = (command ?? '').trim()
  if (process.platform === 'win32') return trimmed
  const pathStr = buildShellPath(tools).replace(/"/g, '\\"')
  return `export PATH="${pathStr}:$PATH"; ${trimmed}`
}

/** Environment for interactive shells (login + Homebrew + detected node tools). */
async function getTerminalEnv() {
  const tools = await getTools()
  const env = getEnhancedEnv(tools)
  const pathKey = process.platform === 'win32' ? 'Path' : 'PATH'
  return {
    ...env,
    HOME: env.HOME || os.homedir(),
    USER: env.USER || os.userInfo().username,
    SHELL: env.SHELL || '/bin/zsh',
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    [pathKey]: env[pathKey] || buildShellPath(tools),
  }
}

function rewriteCommand(command, tools) {
  const trimmed = (command ?? '').trim()
  if (!trimmed) return { ok: true, command: trimmed }

  const match = trimmed.match(/^(npm|npx|node)(\s|$)/)
  if (!match) {
    return { ok: true, command: trimmed, env: getEnhancedEnv(tools) }
  }

  const kind = match[1]
  const toolPath = tools?.[kind]
  if (!toolPath) {
    return { ok: false, error: NPM_NOT_FOUND_MSG, code: 'TOOLS_NOT_FOUND' }
  }

  const rest = trimmed.slice(kind.length)
  return {
    ok: true,
    command: `${toolPath}${rest}`,
    env: getEnhancedEnv(tools),
    rewritten: true,
  }
}

function rewriteTerminalData(data, tools) {
  if (!data || typeof data !== 'string') return { ok: true, data }

  const lines = data.split('\n')
  let blocked = null

  const out = lines.map((line, idx) => {
    const isLast = idx === lines.length - 1
    const bare = line.replace(/\r$/, '').trim()
    if (!bare || (!isLast && line === '')) return line

    const r = rewriteCommand(bare, tools)
    if (!r.ok) {
      blocked = r
      return line
    }
    if (r.command === bare) return line
    const suffix = line.endsWith('\r') ? '\r' : ''
    return r.command + suffix
  })

  if (blocked) return { ok: false, error: blocked.error, code: blocked.code }
  return { ok: true, data: out.join('\n') }
}

function formatSpawnFailure(err, stderr = '') {
  const msg = `${err?.message ?? ''} ${stderr}`.toLowerCase()
  if (
    msg.includes('enoent') ||
    msg.includes('command not found') ||
    msg.includes('not found')
  ) {
    return NPM_NOT_FOUND_MSG
  }
  return err?.message || stderr || NPM_NOT_FOUND_MSG
}

/**
 * Run a shell command via login zsh (same PATH as Cursor terminal).
 * macOS: /bin/zsh -lc 'export PATH=…; npm run dev'
 */
function spawnViaLoginShell(command, options = {}) {
  const {
    cwd,
    env: extraEnv,
    detached = false,
    stdio = ['ignore', 'pipe', 'pipe'],
    onStdout,
    onStderr,
    onClose,
    onError,
    onLog,
    onDone,
  } = options

  return getTools().then((tools) => {
    const trimmed = (command ?? '').trim()
    if (!trimmed) {
      const err = { message: 'Empty command', code: 'EMPTY' }
      onError?.(err)
      onDone?.({ ok: false, ...err })
      return null
    }

    const mergedEnv = buildSpawnEnv(tools, extraEnv)
    let stderr = ''

    if (process.platform === 'win32') {
      const child = spawn(getLoginShell(), ['/d', '/s', '/c', trimmed], {
        cwd,
        env: mergedEnv,
        shell: false,
        detached,
        stdio,
      })
      attachChildIo(child, { onStdout, onStderr, onLog, onClose, onError, onDone, getStderr: () => stderr, setStderr: (t) => { stderr += t } })
      return child
    }

    const shell = getLoginShell()
    const inner = wrapCommandForLoginShell(trimmed, tools)
    const child = spawn(shell, ['-lc', inner], {
      cwd,
      env: mergedEnv,
      shell: false,
      detached: process.platform !== 'win32' && detached,
      stdio,
    })

    attachChildIo(child, { onStdout, onStderr, onLog, onClose, onError, onDone, getStderr: () => stderr, setStderr: (t) => { stderr += t } })
    return child
  })
}

function attachChildIo(
  child,
  { onStdout, onStderr, onLog, onClose, onError, onDone, getStderr, setStderr }
) {
  child.stdout?.on('data', (b) => {
    const text = b.toString()
    onStdout?.(b)
    onLog?.(text)
  })
  child.stderr?.on('data', (b) => {
    const text = b.toString()
    setStderr(text)
    onStderr?.(b)
    onLog?.(text.startsWith('[stderr]') ? text : `[stderr] ${text}`)
  })
  child.on('close', (code) => {
    onClose?.(code)
    if (onDone) {
      if (code === 0) onDone({ ok: true })
      else {
        onDone({
          ok: false,
          error:
            formatSpawnFailure(null, getStderr()) ||
            `Command exited with code ${code ?? '?'}`,
          code: 'COMMAND_FAILED',
        })
      }
    }
  })
  child.on('error', (err) => {
    const payload = { message: formatSpawnFailure(err, getStderr()), code: 'SPAWN_ERROR' }
    onError?.(payload)
    onDone?.({ ok: false, error: payload.message, code: payload.code })
  })
}

function spawnResolvedCommand(command, { cwd, env, onStdout, onStderr, onClose, onError }) {
  return spawnViaLoginShell(command, { cwd, env, onStdout, onStderr, onClose, onError })
}

function spawnNpmInstall(cwd, { onLog, onDone }) {
  return spawnViaLoginShell('npm install', { cwd, onLog, onDone })
}

/** One-shot command for agent verification (login shell, captured output). */
async function runLoginShellCommand(command, { cwd, timeoutMs = 90_000 } = {}) {
  const trimmed = (command ?? '').trim()
  if (!trimmed) {
    return { ok: false, command: '', output: '', error: 'Empty command', code: 'EMPTY' }
  }

  return new Promise((resolve) => {
    let output = ''
    let settled = false
    const finish = (payload) => {
      if (settled) return
      settled = true
      resolve({
        command: trimmed,
        output: output.slice(-8000),
        ...payload,
      })
    }

    void spawnViaLoginShell(trimmed, {
      cwd,
      onLog: (text) => {
        output += text
      },
      onDone: (result) => {
        finish({
          ok: !!result.ok,
          error: result.error,
          code: result.code,
        })
      },
      onError: (err) => {
        finish({ ok: false, error: err?.message ?? NPM_NOT_FOUND_MSG, code: err?.code ?? 'SPAWN_ERROR' })
      },
    }).then((child) => {
      if (!child) {
        finish({ ok: false, error: NPM_NOT_FOUND_MSG, code: 'TOOLS_NOT_FOUND' })
        return
      }
      const timer = setTimeout(() => {
        try {
          child.kill('SIGTERM')
        } catch {
          /* ignore */
        }
        finish({ ok: false, error: `Command timed out after ${timeoutMs}ms`, code: 'TIMEOUT' })
      }, timeoutMs)
      child.on('close', () => clearTimeout(timer))
    })
  })
}

function attachDevServerProcess(child, { command, cwd, eventSender, pushDevLog, setStatus, broadcast }) {
  child.stdout?.on('data', (buf) => {
    const text = buf.toString()
    text.split('\n').forEach((line) => {
      if (line.trim()) pushDevLog(line, eventSender)
    })
    if (text.includes('Local:') || text.includes('ready')) setStatus('running')
    broadcast(eventSender)
  })

  child.stderr?.on('data', (buf) => {
    buf
      .toString()
      .split('\n')
      .forEach((line) => {
        if (line.trim()) pushDevLog(`[stderr] ${line}`, eventSender)
      })
    broadcast(eventSender)
  })

  child.on('spawn', () => {
    setStatus('running')
    pushDevLog(`Running command: ${command} in ${cwd}`, eventSender)
    broadcast(eventSender)
  })

  child.on('error', (err) => {
    setStatus('error')
    pushDevLog(formatSpawnFailure(err), eventSender)
    broadcast(eventSender)
  })

  child.on('close', (code) => {
    pushDevLog(`Dev server exited (code ${code ?? '?'})`, eventSender)
    broadcast(eventSender)
  })
}

const activeShellStreams = new Map()

function registerToolsIpc(ipcMain, { getRepoPath } = {}) {
  loadOverridesFromDisk()

  ipcMain.handle('tools:detect', async (_e, force = false) => {
    return getTools(!!force)
  })

  ipcMain.handle('tools:get', async () => getTools(false))

  ipcMain.handle('tools:set-overrides', async (_e, next) => {
    return setOverrides(next ?? {})
  })

  ipcMain.handle('tools:run-command', async (_e, projectId, command, options = {}) => {
    const cwd =
      options?.cwd ||
      (projectId && getRepoPath?.(projectId)) ||
      process.cwd()
    return runLoginShellCommand(command, {
      cwd,
      timeoutMs: options?.timeoutMs,
    })
  })

  ipcMain.handle('tools:run-command-stream', async (event, projectId, command, options = {}) => {
    const trimmed = (command ?? '').trim()
    const streamId = `shell-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    if (!trimmed) {
      return { ok: false, streamId, error: 'Empty command' }
    }
    const cwd =
      options?.cwd ||
      (projectId && getRepoPath?.(projectId)) ||
      process.cwd()
    const timeoutMs = options?.timeoutMs ?? 90_000
    const sender = event.sender
    let output = ''
    let settled = false

    const finish = (payload) => {
      if (settled) return
      settled = true
      activeShellStreams.delete(streamId)
      sender.send('agent-shell:done', {
        streamId,
        command: trimmed,
        output: output.slice(-8000),
        ...payload,
      })
    }

    const child = await spawnViaLoginShell(trimmed, {
      cwd,
      onLog: (text) => {
        output += text
        sender.send('agent-shell:chunk', { streamId, text })
      },
      onDone: (result) => {
        finish({
          ok: !!result.ok,
          error: result.error,
          code: result.code,
        })
      },
      onError: (err) => {
        finish({
          ok: false,
          error: err?.message ?? NPM_NOT_FOUND_MSG,
          code: err?.code ?? 'SPAWN_ERROR',
        })
      },
    })

    if (!child) {
      finish({ ok: false, error: NPM_NOT_FOUND_MSG, code: 'TOOLS_NOT_FOUND' })
      return { ok: false, streamId, error: NPM_NOT_FOUND_MSG }
    }

    activeShellStreams.set(streamId, child)
    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM')
      } catch {
        /* ignore */
      }
      finish({ ok: false, error: `Command timed out after ${timeoutMs}ms`, code: 'TIMEOUT' })
    }, timeoutMs)
    child.on('close', () => clearTimeout(timer))

    return { ok: true, streamId, command: trimmed }
  })

  ipcMain.handle('tools:abort-command-stream', async (_e, streamId) => {
    const child = activeShellStreams.get(streamId)
    if (child) {
      try {
        child.kill('SIGTERM')
      } catch {
        /* ignore */
      }
      activeShellStreams.delete(streamId)
    }
    return { ok: true }
  })
}

module.exports = {
  NPM_NOT_FOUND_MSG,
  registerToolsIpc,
  getTools,
  setOverrides,
  getEnhancedEnv,
  getTerminalEnv,
  getLoginShell,
  buildSpawnEnv,
  wrapCommandForLoginShell,
  rewriteCommand,
  rewriteTerminalData,
  spawnViaLoginShell,
  runLoginShellCommand,
  spawnResolvedCommand,
  spawnNpmInstall,
  attachDevServerProcess,
  formatSpawnFailure,
}
