import {
  createFreshDomainRunContext,
  detectAppIntent,
} from '@/lib/agent/app-intent'
import { findPackByProfileId, getPackForIntent } from '@/lib/agent/domain-packs'
import { resolveSelectedVerifier } from '@/lib/agent/task-verification/task-type-lock'
import type { TaskRequirement, TaskVerifierProfileId } from '@/lib/agent/task-verification/types'

const GENERIC_UI_REQUIREMENTS: TaskRequirement[] = [
  { id: 'preview_layout_changed', label: 'Layout materially changed', type: 'dom', required: true },
  { id: 'preview_button_count_reasonable', label: 'Interactive controls rendered', type: 'dom', required: true },
  { id: 'preview_no_placeholder_ui', label: 'No obvious placeholder-only UI', type: 'dom', required: true },
]

export function detectVerifierProfile(objective: string): TaskVerifierProfileId {
  return resolveSelectedVerifier(objective)
}

/** Profile from current objective only — ignores stale stored verifier profile. */
export function resolveVerifierProfileForObjective(
  objective: string,
  _storedProfileId?: TaskVerifierProfileId
): TaskVerifierProfileId {
  return createFreshDomainRunContext(objective).profileId
}

export function extractTaskRequirements(
  objective: string,
  profileId?: TaskVerifierProfileId
): TaskRequirement[] {
  const intent = detectAppIntent(objective)
  const packByIntent = getPackForIntent(intent)
  if (packByIntent) {
    return packByIntent.extractRequirements(objective)
  }
  const pack = profileId ? findPackByProfileId(profileId) : null
  if (pack) {
    return pack.extractRequirements(objective)
  }
  return GENERIC_UI_REQUIREMENTS.map((r) => ({ ...r }))
}
