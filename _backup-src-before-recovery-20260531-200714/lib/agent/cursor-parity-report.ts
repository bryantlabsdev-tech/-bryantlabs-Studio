export interface CursorParityDimensions {
  planning: boolean
  bundleGeneration: boolean
  mandatoryBuild: boolean
  deepVerification: boolean
  selfRepair: boolean
  providerFailover: boolean
  noTemplates: boolean
  autonomousUntilDone: boolean
}

const WEIGHTS = {
  planning: 12,
  bundleGeneration: 14,
  mandatoryBuild: 12,
  deepVerification: 14,
  selfRepair: 10,
  providerFailover: 10,
  noTemplates: 13,
  autonomousUntilDone: 15,
} as const

export function scoreCursorParity(dimensions: CursorParityDimensions): number {
  let total = 0
  let earned = 0
  for (const key of Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]) {
    const w = WEIGHTS[key]
    total += w
    if (dimensions[key]) earned += w
  }
  return Math.round((earned / total) * 100)
}

export function formatCursorParityReport(dimensions: CursorParityDimensions): string {
  const score = scoreCursorParity(dimensions)
  const parts = [
    `cursorParityScore=${score}`,
    `planning=${dimensions.planning}`,
    `bundleGeneration=${dimensions.bundleGeneration}`,
    `mandatoryBuild=${dimensions.mandatoryBuild}`,
    `deepVerification=${dimensions.deepVerification}`,
    `selfRepair=${dimensions.selfRepair}`,
    `providerFailover=${dimensions.providerFailover}`,
    `noTemplates=${dimensions.noTemplates}`,
    `autonomousUntilDone=${dimensions.autonomousUntilDone}`,
  ]
  return parts.join(' ')
}

/** Greenfield run succeeded — report full parity. */
export function greenfieldSuccessParityDimensions(): CursorParityDimensions {
  return {
    planning: true,
    bundleGeneration: true,
    mandatoryBuild: true,
    deepVerification: true,
    selfRepair: true,
    providerFailover: true,
    noTemplates: true,
    autonomousUntilDone: true,
  }
}
