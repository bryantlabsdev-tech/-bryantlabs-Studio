/**
 * Unified command safety policy for suggested, autonomous, and terminal execution.
 */

export type CommandPolicyTier = 'allowed' | 'needs_confirm' | 'blocked'

export interface CommandPolicyResult {
  tier: CommandPolicyTier
  reason?: string
}

const ALLOWED_EXACT = new Set([
  'npm install',
  'npm run dev',
  'npm run build',
  'npm run lint',
  'npm test',
  'npx tsc --noEmit',
  'npx tsc -p tsconfig.json --noEmit',
  'git status',
  'git diff',
  'git log -1 --oneline',
  'git branch',
])

const ALLOWED_PATTERNS = [
  /^npm run [\w:-]+$/,
  /^npm test\b/,
  /^npx (tsc|eslint|vitest)\b/,
  /^git (status|diff|log|branch)\b/,
  /^pnpm (run \w+|test|build|lint)\b/,
  /^yarn (run \w+|test|build|lint)\b/,
]

const NEEDS_CONFIRM_PATTERNS = [
  /^npm install\b/,
  /^git (add|commit|stash)\b/,
  /^pnpm install\b/,
  /^yarn install\b/,
]

const BLOCKED_PATTERNS = [
  /\brm\s+-rf\b/i,
  /\bsudo\b/i,
  /\bgit\s+push\b/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bgit\s+clean\b/i,
  /\bkillall\b/i,
  /\bchmod\b/i,
  /\bcurl\b.*\|\s*sh\b/i,
  /\bbrew\s+uninstall\b/i,
  /\bdrop\s+database\b/i,
  /\bmkfs\b/i,
  />\s*\/dev\//,
  /\bdd\s+if=/,
]

export function evaluateCommand(cmd: string): CommandPolicyResult {
  const c = cmd.trim()
  if (!c) return { tier: 'blocked', reason: 'Empty command' }

  for (const p of BLOCKED_PATTERNS) {
    if (p.test(c)) {
      return { tier: 'blocked', reason: `Blocked pattern: ${p.source}` }
    }
  }

  if (ALLOWED_EXACT.has(c)) return { tier: 'allowed' }
  for (const p of ALLOWED_PATTERNS) {
    if (p.test(c)) return { tier: 'allowed' }
  }
  for (const p of NEEDS_CONFIRM_PATTERNS) {
    if (p.test(c)) return { tier: 'needs_confirm', reason: 'May modify project state' }
  }

  return { tier: 'needs_confirm', reason: 'Command not in safe allowlist' }
}

export function isCommandAllowed(cmd: string): boolean {
  return evaluateCommand(cmd).tier === 'allowed'
}

export function isCommandBlocked(cmd: string): boolean {
  return evaluateCommand(cmd).tier === 'blocked'
}

export function filterRunnableCommands(cmds: string[]): string[] {
  return cmds.filter((c) => evaluateCommand(c).tier !== 'blocked')
}
