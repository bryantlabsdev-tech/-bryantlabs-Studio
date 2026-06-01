import { cn } from '@/lib/utils'
import { usePerformanceStore } from '@/store/usePerformanceStore'
import { AGENT_MODE_OPTIONS } from '@/lib/performance/tier'
import type { PerformanceTier } from '@/lib/performance/tier'

const TIERS = AGENT_MODE_OPTIONS.map((m) => ({
  id: m.id as PerformanceTier,
  label: `${m.icon} ${m.label}`,
  hint: m.hint,
}))

export function PerformanceTierToggle({ compact }: { compact?: boolean }) {
  const tier = usePerformanceStore((s) => s.tier)
  const setTier = usePerformanceStore((s) => s.setTier)
  const thinkingLabel = usePerformanceStore((s) => s.thinkingLabel)

  return (
    <div className={cn('flex items-center gap-2', compact ? 'shrink-0' : '')}>
      <div
        className="inline-flex rounded-lg border border-bl-border/60 bg-bl-surface-2/40 p-0.5"
        role="group"
        aria-label="Performance tier"
      >
        {TIERS.map((t) => (
          <button
            key={t.id}
            type="button"
            title={t.hint}
            onClick={() => setTier(t.id)}
            className={cn(
              'px-2.5 py-1 rounded-md text-[10px] font-medium transition-colors',
              tier === t.id
                ? 'bg-bl-accent/20 text-bl-accent'
                : 'text-bl-muted hover:text-bl-text'
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {thinkingLabel && (
        <span className="text-[10px] text-bl-muted truncate max-w-[140px]" title={thinkingLabel}>
          {thinkingLabel}
        </span>
      )}
    </div>
  )
}
