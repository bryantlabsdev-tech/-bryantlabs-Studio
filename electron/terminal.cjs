const { spawn } = require('child_process')
const os = require('os')
const { tlog } = require('./terminal-debug.cjs')

let nodePty = null
try {
  nodePty = require('node-pty')
} catch {
  nodePty = null
}

function getDefaultShell() {
  if (process.platform === 'win32') return process.env.COMSPEC || 'cmd.exe'
  return process.env.SHELL || '/bin/zsh'
}

function getShellArgs() {
  if (process.platform === 'win32') return []
  return ['-l', '-i']
}

function spawnWithPseudoTty(shell, args, workdir, mergedEnv) {
  const platform = process.platform
  if (platform === 'darwin') {
    return spawn('script', ['-q', '/dev/null', shell, ...args], {
      cwd: workdir,
      env: mergedEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
  }
  if (platform === 'linux') {
    const cmd = [shell, ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')
    return spawn('script', ['-q', '-c', cmd, '/dev/null'], {
      cwd: workdir,
      env: mergedEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
  }
  return spawn(shell, args, {
    cwd: workdir,
    env: mergedEnv,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
}

/**
 * Interactive terminal session (node-pty when available, else script+pipe or plain spawn).
 */
function createInteractiveTerminal({ cwd, cols, rows, onData, onExit, env }) {
  const shell = getDefaultShell()
  const workdir = cwd || os.homedir()
  const mergedEnv = {
    ...env,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
  }

  if (nodePty && process.platform !== 'win32') {
    try {
      const ptyProcess = nodePty.spawn(shell, getShellArgs(), {
        name: 'xterm-256color',
        cols: Math.max(cols || 80, 2),
        rows: Math.max(rows || 24, 2),
        cwd: workdir,
        env: mergedEnv,
      })
      ptyProcess.onData((data) => onData(data))
      ptyProcess.onExit(({ exitCode }) => onExit({ exitCode: exitCode ?? 0 }))
      tlog('session created', { kind: 'pty', cwd: workdir })
      return { kind: 'pty', ptyProcess, child: null }
    } catch (err) {
      tlog('node-pty spawn failed, falling back', err instanceof Error ? err.message : err)
    }
  }

  const args = getShellArgs()
  const useScript = process.platform === 'darwin' || process.platform === 'linux'
  const child = useScript
    ? spawnWithPseudoTty(shell, args, workdir, mergedEnv)
    : spawn(shell, args, {
        cwd: workdir,
        env: mergedEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      })

  if (child.stdin) {
    try {
      child.stdin.setDefaultEncoding('utf8')
    } catch {
      /* ignore */
    }
  }

  const forward = (buf) => onData(buf.toString())
  child.stdout.on('data', forward)
  child.stderr.on('data', forward)
  child.on('exit', (code) => onExit({ exitCode: code ?? 0 }))
  child.on('error', (err) => onData(`\r\n\x1b[31m${err.message}\x1b[0m\r\n`))

  tlog('session created', { kind: 'spawn', useScript, cwd: workdir, shell })
  return { kind: 'spawn', child, ptyProcess: null }
}

function writeToSession(session, data) {
  if (!data) return { ok: false, reason: 'empty' }
  if (session.kind === 'pty' && session.ptyProcess) {
    try {
      session.ptyProcess.write(data)
      return { ok: true }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'pty write failed'
      tlog('pty write fail', msg)
      return { ok: false, reason: msg }
    }
  }
  if (session.child?.stdin?.writable) {
    try {
      const ok = session.child.stdin.write(data)
      tlog('stdin write', { ok, bytes: Buffer.byteLength(data, 'utf8') })
      return { ok: true }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'stdin write failed'
      tlog('stdin write fail', msg)
      return { ok: false, reason: msg }
    }
  }
  tlog('write fail: no writable stdin')
  return { ok: false, reason: 'no writable stdin' }
}

function resizeSession(session, cols, rows) {
  if (session.kind === 'pty' && session.ptyProcess?.resize) {
    try {
      session.ptyProcess.resize(Math.max(cols, 2), Math.max(rows, 2))
    } catch {
      /* ignore */
    }
  }
}

function killSession(session) {
  if (session.kind === 'pty' && session.ptyProcess) {
    try {
      session.ptyProcess.kill()
    } catch {
      /* ignore */
    }
    return
  }
  if (session.child) {
    try {
      session.child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
  }
}

/** Extract a submitted command line when user presses Enter. */
function extractSubmittedLine(data) {
  if (!data || !/[\r\n]/.test(data)) return null
  const chunk = data.split(/\r|\n/)[0] ?? ''
  return chunk.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim()
}

module.exports = {
  createInteractiveTerminal,
  writeToSession,
  resizeSession,
  killSession,
  extractSubmittedLine,
}
