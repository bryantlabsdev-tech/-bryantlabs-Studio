export type ConfidenceTier = 'safe' | 'moderate' | 'risky'

/** User-facing apply guidance from patch confidence score (0–100). */
export function getConfidenceTier(score: number): ConfidenceTier {
  if (score >= 90) return 'safe'
  if (score >= 70) return 'moderate'
  if (score < 50) return 'risky'
  return 'moderate'
}

export function confidenceTierLabel(tier: ConfidenceTier): string {
  switch (tier) {
    case 'safe':
      return 'Safe'
    case 'moderate':
      return 'Moderate'
    case 'risky':
      return 'Risky'
  }
}

export function confidenceTierHint(tier: ConfidenceTier): string {
  switch (tier) {
    case 'safe':
      return '90+ — likely safe to apply'
    case 'moderate':
      return '70+ — review suggested'
    case 'risky':
      return 'Below 50 — careful review'
  }
}

export function confidenceTierClass(tier: ConfidenceTier): string {
  switch (tier) {
    case 'safe':
      return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
    case 'moderate':
      return 'text-violet-300 border-violet-500/30 bg-violet-500/10'
    case 'risky':
      return 'text-amber-300 border-amber-500/30 bg-amber-500/10'
  }
}
