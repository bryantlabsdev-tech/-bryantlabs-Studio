import type { AgentPlan } from '@/types/agent'
import type { ProjectProfile } from '@/types'
import {
  buildAgentProfileBlock,
  buildProjectContext,
  normalizeProjectProfile,
} from '@/lib/projects'
import type { IndexedPathCatalog } from '@/lib/agent/paths'

export interface AgentRunContextInput {
  project: ProjectProfile
  objective: string
  plan?: AgentPlan | null
  preEditScanSummary?: string
}

/** Top-level folders + extension counts from indexed catalog. */
export function buildProjectStructureSummary(catalog: IndexedPathCatalog): string {
  const dirs = new Set<string>()
  const extCounts = new Map<string, number>()
  for (const e of catalog.entries) {
    const parts = e.path.replace(/\\/g, '/').split('/')
    if (parts.length > 1) dirs.add(parts[0])
    const ext = e.extension || '(none)'
    extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1)
  }
  const topDirs = [...dirs].sort().slice(0, 12)
  const topExts = [...extCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([ext, n]) => `${ext}: ${n}`)
  const lines = [
    `Indexed files: ${catalog.entries.length}`,
    topDirs.length ? `Top folders: ${topDirs.join(', ')}` : '',
    topExts.length ? `By type: ${topExts.join(', ')}` : '',
  ].filter(Boolean)
  return lines.join('\n')
}

export function buildPlanStepsOutline(plan: AgentPlan): string {
  if (!plan.steps.length) return ''
  return plan.steps
    .map(
      (s, i) =>
        `${i + 1}. ${s.title}${s.files.length ? ` (${s.files.slice(0, 4).join(', ')})` : ''}`
    )
    .join('\n')
}

/** Cursor-style label for the current plan step during tool loop. */
export function getPlanProgressLabel(
  plan: AgentPlan,
  toolStepIndex: number,
  tool?: string,
  path?: string
): string | null {
  if (!plan.steps.length) return null

  let stepIdx = 0
  if (path) {
    const norm = path.replace(/\\/g, '/')
    const byFile = plan.steps.findIndex((s) =>
      s.files.some((f) => {
        const nf = f.replace(/\\/g, '/')
        return norm === nf || norm.endsWith(`/${nf}`) || nf.endsWith(norm)
      })
    )
    if (byFile >= 0) stepIdx = byFile
    else {
      const byPlanFile = plan.filesLikelyChanged.findIndex(
        (f) => f.path === norm || norm.endsWith(f.path)
      )
      if (byPlanFile >= 0) {
        stepIdx = Math.min(plan.steps.length - 1, byPlanFile)
      } else {
        stepIdx = Math.min(
          plan.steps.length - 1,
          Math.max(0, Math.floor((toolStepIndex - 1) / 2))
        )
      }
    }
  } else {
    stepIdx = Math.min(
      plan.steps.length - 1,
      Math.max(0, Math.floor((toolStepIndex - 1) / 2))
    )
  }

  const step = plan.steps[stepIdx]
  const fileLabel = path ? path.split('/').pop() : ''
  const verb =
    tool === 'read_file'
      ? 'Inspecting'
      : tool === 'edit_file'
        ? 'Editing'
        : tool === 'grep' || tool === 'codebase_search'
          ? 'Searching'
          : tool === 'list_dir'
            ? 'Exploring'
            : 'Working on'

  const filePart = fileLabel ? ` ${fileLabel}` : ''
  return `Step ${stepIdx + 1}/${plan.steps.length}: ${verb}${filePart} — ${step.title}`
}

/**
 * Structured block injected into planner + tool loop so the model
 * does not need the user to repeat project context every run.
 */
export function buildAgentRunContextBlock(input: AgentRunContextInput): string {
  const { project, objective, plan, preEditScanSummary } = input
  const baseGoal = objective.split('\n\nUser follow-up:')[0].split('\n\nRUN MEMORY')[0].trim()
  const profileBlock = buildAgentProfileBlock(project)
  const extendedContext = buildProjectContext(project)

  const lines: string[] = [
    '## AGENT RUN CONTEXT (auto-injected)',
    '',
    profileBlock,
    '',
    `### This run's task`,
    baseGoal.slice(0, 1200),
  ]

  if (extendedContext && !extendedContext.includes('Profile incomplete')) {
    lines.push('', '### Additional project notes', extendedContext.slice(0, 1500))
  }

  if (plan) {
    lines.push('', `### Plan focus`, plan.summary.slice(0, 400))
    const outline = buildPlanStepsOutline(plan)
    if (outline) {
      lines.push('', '### Planned steps', outline)
    }
    if (plan.filesLikelyChanged.length) {
      lines.push(
        '',
        '### Target files',
        plan.filesLikelyChanged
          .slice(0, 8)
          .map((f) => `- ${f.path}: ${f.reason.slice(0, 80)}`)
          .join('\n')
      )
    }
  }

  if (preEditScanSummary?.trim()) {
    lines.push('', '### Pre-edit inspection', preEditScanSummary.trim())
  }

  const profileRules = normalizeProjectProfile(project).buildRules
  lines.push('', '### Runtime agent rules')
  if (profileRules.length) {
    for (const r of profileRules) lines.push(`- ${r}`)
  }
  lines.push(
    '- Inspect listed files before editing; do not guess file contents.',
    '- Edit only files required for this run; leave unrelated files unchanged.',
    '- Stop when the task is done; do not modify unrelated projects or files.'
  )

  return lines.join('\n')
}
