import type { AppIntent } from '@/lib/agent/app-intent'
import type { DomainDetectionResult, DomainPack } from '@/lib/agent/domain-packs/types'
import { genericPack } from '@/lib/agent/domain-packs/generic-pack'

/** Only the generic pack is registered — no app-type-specific verification packs. */
const ACTIVE_PACK: DomainPack = genericPack

export function getDomainPacks(): DomainPack[] {
  return []
}

export function getPackForIntent(_intent: AppIntent): DomainPack | null {
  return ACTIVE_PACK
}

export function findPackByIntent(_intent: AppIntent): DomainPack | null {
  return ACTIVE_PACK
}

/** Domain pack detection disabled — planning uses dynamic blueprint only. */
export function detectDomainPack(_objective: string): DomainDetectionResult | null {
  return null
}

export function findPackByProfileId(profileId: string): DomainPack | null {
  if (profileId === ACTIVE_PACK.profileId || profileId === 'generic_react_ui') {
    return ACTIVE_PACK
  }
  return null
}

export { genericPack }
