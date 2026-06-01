/** Debug logging for terminal IPC/PTY (BLAI_TERMINAL_DEBUG=1). */
const ENABLED =
  process.env.BLAI_TERMINAL_DEBUG === '1' || process.env.BLAI_TERMINAL_DEBUG === 'true'

function tlog(...args) {
  if (ENABLED) console.log('[terminal:main]', ...args)
}

module.exports = { terminalDebugEnabled: () => ENABLED, tlog }
