import type { ProjectProfile } from '@/types'

export const DEFAULT_BUILD_RULES: readonly string[] = [
  'Keep prompts small',
  'Avoid unrelated files',
  'Prefer focused edits',
  'Confirm build passes',
]

export function normalizeProjectProfile(project: ProjectProfile): ProjectProfile {
  const buildRules =
    Array.isArray(project.buildRules) && project.buildRules.length > 0
      ? project.buildRules.filter((r) => typeof r === 'string' && r.trim())
      : [...DEFAULT_BUILD_RULES]

  const currentGoal =
    (project.currentGoal ?? '').trim() ||
    (project.purpose ?? '').trim() ||
    ''

  const projectType = (project.projectType ?? '').trim()

  return {
    ...project,
    projectType,
    currentGoal,
    buildRules,
    memoryNotes: Array.isArray(project.memoryNotes) ? project.memoryNotes : [],
  }
}

export function isAgentProfileGoalMissing(project: ProjectProfile): boolean {
  const p = normalizeProjectProfile(project)
  return !p.currentGoal.trim()
}

/** True when agent-critical profile fields are mostly empty */
export function isAgentProfileSparse(project: ProjectProfile): boolean {
  const p = normalizeProjectProfile(project)
  return (
    !p.currentGoal.trim() &&
    !p.projectType.trim() &&
    !p.techStack.trim()
  )
}

export function buildRulesToText(rules: string[]): string {
  return rules.join('\n')
}

export function parseBuildRulesFromText(text: string): string[] {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean)
  return lines.length ? lines : [...DEFAULT_BUILD_RULES]
}

/**
 * Profile block injected into every agent run (planner + tool loop).
 */
export function buildAgentProfileBlock(project: ProjectProfile): string {
  const p = normalizeProjectProfile(project)
  const lines: string[] = [
    '## PROJECT PROFILE',
    `- Project name: ${p.name}`,
  ]

  if (p.projectType) lines.push(`- Project type: ${p.projectType}`)
  if (p.currentGoal) lines.push(`- Current goal: ${p.currentGoal}`)
  if (p.techStack) lines.push(`- Tech stack: ${p.techStack}`)
  if (p.buildRules.length) {
    lines.push('- Build rules:', ...p.buildRules.map((r) => `  · ${r}`))
  }

  const extra: [string, string][] = [
    ['Purpose (notes)', p.purpose],
    ['Current status', p.currentStatus],
    ['Known bugs', p.knownBugs],
    ['Next features', p.nextFeatures],
  ]
  for (const [label, value] of extra) {
    if (value.trim()) lines.push(`- ${label}: ${value.trim().slice(0, 300)}`)
  }

  if (lines.length <= 2) {
    lines.push(
      '- (Profile incomplete — add project type, goal, and tech stack in Project Profile settings.)'
    )
  }

  return lines.join('\n')
}

/** Seed goal from first agent run when profile goal is empty (does not overwrite). */
export function seedCurrentGoalIfEmpty(
  project: ProjectProfile,
  runObjective: string
): ProjectProfile | null {
  const p = normalizeProjectProfile(project)
  if (p.currentGoal.trim()) return null
  const base = runObjective.split('\n\nUser follow-up:')[0].split('\n\nRUN MEMORY')[0].trim()
  if (base.length < 8) return null
  return { ...p, currentGoal: base.slice(0, 2000), updatedAt: Date.now() }
}
