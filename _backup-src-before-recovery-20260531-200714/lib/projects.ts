import type { ProjectProfile } from '@/types'
import { generateId } from '@/lib/utils'
import {
  DEFAULT_BUILD_RULES,
  normalizeProjectProfile,
  buildAgentProfileBlock,
  isAgentProfileSparse,
} from '@/lib/projects/agent-profile'

export {
  DEFAULT_BUILD_RULES,
  normalizeProjectProfile,
  buildAgentProfileBlock,
  buildRulesToText,
  parseBuildRulesFromText,
  isAgentProfileGoalMissing,
  isAgentProfileSparse,
  seedCurrentGoalIfEmpty,
} from '@/lib/projects/agent-profile'

const NOW = Date.now()

const PROJECT_NAMES = [
  'BryantLabs',
  'TrackoraAI',
  'TrackoraHQ',
  'Ummah',
  'Destinee Planner',
  'MuscleBoii',
  'New Project',
] as const

export function slugify(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '-')
}

export function createProjectProfile(
  name: string,
  partial?: Partial<
    Pick<
      ProjectProfile,
      | 'purpose'
      | 'techStack'
      | 'commonCommands'
      | 'currentStatus'
      | 'projectType'
      | 'currentGoal'
      | 'buildRules'
    >
  >
): ProjectProfile {
  const now = NOW
  return normalizeProjectProfile({
    id: generateId(),
    name,
    slug: slugify(name),
    projectType: '',
    currentGoal: '',
    buildRules: [...DEFAULT_BUILD_RULES],
    purpose: '',
    techStack: '',
    currentStatus: '',
    importantNotes: '',
    commonCommands: '',
    environmentNotes: '',
    deploymentInfo: '',
    knownBugs: '',
    nextFeatures: '',
    memoryNotes: [],
    createdAt: now,
    updatedAt: now,
    ...partial,
  })
}

export const DEFAULT_PROJECTS: ProjectProfile[] = PROJECT_NAMES.map((n) =>
  createProjectProfile(n)
)

export function buildProjectContext(project: ProjectProfile): string {
  const p = normalizeProjectProfile(project)
  const agentBlock = buildAgentProfileBlock(p)
  const sections: [string, string][] = [
    ['Purpose', p.purpose],
    ['Tech Stack', p.techStack],
    ['Current Status', p.currentStatus],
    ['Important Notes', p.importantNotes],
    ['Common Commands', p.commonCommands],
    ['Environment Notes', p.environmentNotes],
    ['Deployment Info', p.deploymentInfo],
    ['Known Bugs', p.knownBugs],
    ['Next Features', p.nextFeatures],
  ]

  const filled = sections
    .filter(([, v]) => v.trim().length > 0)
    .map(([k, v]) => `### ${k}\n${v.trim()}`)
    .join('\n\n')

  const memory =
    p.memoryNotes.length > 0
      ? `### Saved Memory\n${p.memoryNotes.map((n, i) => `${i + 1}. ${n}`).join('\n')}`
      : ''

  const body = [agentBlock, filled, memory].filter(Boolean).join('\n\n')
  if (!filled && !memory && isAgentProfileSparse(p)) {
    return `${agentBlock}\n\nProject: ${p.name} (add goal and stack in Project Profile)`
  }
  return `## Project: ${p.name}\n\n${body}`
}
