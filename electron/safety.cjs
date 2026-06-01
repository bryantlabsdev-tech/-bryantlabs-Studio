/** Block obviously destructive shell commands unless user confirms in renderer */
const DESTRUCTIVE_PATTERNS = [
  /\brm\s+(-[a-zA-Z]*f[a-zA-Z]*\s+|-\S*f\S*\s+).+/i,
  /\brm\s+-rf\b/i,
  /\bsudo\s+/i,
  /\bmkfs\b/i,
  /\bdd\s+if=/i,
  /\b>\s*\/dev\/(sd|disk)/i,
  /\bformat\s+[a-z]:/i,
  /\bdiskutil\s+erase\b/i,
  /\b:(){ :|:& };:/,
  /\bchmod\s+-R\s+777\s+\//i,
  /\bchown\s+-R\s+.+\s+\//i,
]

function isDestructiveCommand(command) {
  const trimmed = command.trim()
  if (!trimmed) return false
  return DESTRUCTIVE_PATTERNS.some((re) => re.test(trimmed))
}

module.exports = { isDestructiveCommand, DESTRUCTIVE_PATTERNS }
