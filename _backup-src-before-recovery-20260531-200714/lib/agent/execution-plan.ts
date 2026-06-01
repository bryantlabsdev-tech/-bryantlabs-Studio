import type { AgentPlan } from '@/types/agent'
import type { ExecutionPlanStep } from '@/types/agent-run'
import { generateId } from '@/lib/utils'
import { filterRunnableCommands } from '@/lib/agent/safe-command-policy'
import { buildDefaultCommands } from '@/lib/agent/commands'

export function buildExecutionPlanFromAgentPlan(
  plan: AgentPlan,
  suggestedCommands: string[] = []
): ExecutionPlanStep[] {
  const steps: ExecutionPlanStep[] = []
  let order = 0

  for (const s of plan.steps) {
    const files = s.files.length ? s.files : plan.filesLikelyChanged.map((f) => f.path).slice(0, 4)
    steps.push({
      id: generateId(),
      order: order++,
      kind: 'edit',
      title: s.title,
      description: s.description,
      files,
      status: 'pending',
    })
  }

  if (!steps.length && plan.filesLikelyChanged.length) {
    steps.push({
      id: generateId(),
      order: order++,
      kind: 'edit',
      title: 'Apply planned file changes',
      description: plan.summary,
      files: plan.filesLikelyChanged.map((f) => f.path),
      status: 'pending',
    })
  }

  const cmds = filterRunnableCommands([
    ...suggestedCommands,
    ...buildDefaultCommands(plan, []),
  ]).slice(0, 4)

  for (const cmd of cmds) {
    steps.push({
      id: generateId(),
      order: order++,
      kind: 'command',
      title: `Run: ${cmd}`,
      description: `Verify project after edits`,
      command: cmd,
      status: 'pending',
    })
  }

  steps.push({
    id: generateId(),
    order: order++,
    kind: 'verify',
    title: 'Verify build & diagnostics',
    description: 'Check dev server logs and TypeScript errors',
    status: 'pending',
  })

  return steps
}

export function markPlanStep(
  plan: ExecutionPlanStep[],
  index: number,
  status: ExecutionPlanStep['status']
): ExecutionPlanStep[] {
  return plan.map((s, i) => (i === index ? { ...s, status } : s))
}
