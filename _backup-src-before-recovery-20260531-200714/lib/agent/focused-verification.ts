import type { AgentPatch } from '@/types/agent'

/**
 * Verification commands prioritized for agent edits: typecheck first, then build.
 * Skips noisy defaults like `git status` during autonomous runs.
 */
export function buildFocusedVerificationCommands(opts: {
  patches: AgentPatch[]
  executionPlanCommands?: string[]
  /** When false (light verify budget), skip npm run build */
  includeFullBuild?: boolean
}): string[] {
  const { patches, executionPlanCommands = [], includeFullBuild = true } = opts
  const hasTs = patches.some((p) => /\.(ts|tsx)$/.test(p.path))
  const cmds: string[] = []

  if (hasTs) cmds.push('npx tsc --noEmit')
  if (includeFullBuild) cmds.push('npm run build')

  if (cmds.length) return cmds

  const fromPlan = executionPlanCommands.filter(Boolean)
  if (fromPlan.length) return fromPlan.slice(0, 2)

  return hasTs ? ['npx tsc --noEmit'] : ['npm run build']
}

export function formatVerificationProgressLabel(command: string): string {
  if (/tsc/i.test(command)) return 'Running TypeScript check…'
  if (/build/i.test(command)) return 'Running production build…'
  if (/test/i.test(command)) return 'Running tests…'
  return `Running: ${command.slice(0, 60)}…`
}
