import type { AgentPatch, AgentPlan } from '@/types/agent'
import {
  isCommandAllowed,
  isCommandBlocked,
  filterRunnableCommands,
} from '@/lib/agent/safe-command-policy'

/** @deprecated Use evaluateCommand from safe-command-policy */
export function isCommandSafe(cmd: string): boolean {
  return !isCommandBlocked(cmd) && isCommandAllowed(cmd)
}

export function buildDefaultCommands(plan: AgentPlan | null, patches: AgentPatch[]): string[] {
  const cmds = new Set<string>(['git status', 'git diff'])

  if (patches.some((p) => p.path.includes('package.json'))) {
    cmds.add('npm install')
  }

  const hasTs = patches.some((p) => /\.(ts|tsx)$/.test(p.path))
  if (hasTs) {
    cmds.add('npx tsc --noEmit')
  }

  cmds.add('npm run build')
  cmds.add('npm run dev')

  if (plan?.filesLikelyChanged.some((f) => f.risk === 'high')) {
    cmds.add('npm test')
  }

  return filterRunnableCommands([...cmds])
}

export function mergeSuggestedCommands(
  fromAi: string[] | undefined | null,
  plan: AgentPlan | null,
  patches: AgentPatch[]
): string[] {
  const merged = new Set<string>()
  const aiCommands = Array.isArray(fromAi) ? fromAi : []
  for (const c of [...aiCommands, ...buildDefaultCommands(plan, patches)]) {
    const t = c.trim()
    if (t && !isCommandBlocked(t)) merged.add(t)
  }
  return filterRunnableCommands([...merged])
}
