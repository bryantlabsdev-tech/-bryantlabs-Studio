import { cn } from '@/lib/utils'
import { usePerformanceStore } from '@/store/usePerformanceStore'
import { AGENT_MODE_OPTIONS, getAgentModeOption } from '@/lib/performance/tier'
import type { PerformanceTier } from '@/lib/performance/tier'

export function AgentModeToggle({ compact }: { compact?: boolean }) {
  const tier = usePerformanceStore((s) => s.tier)
  const setTier = usePerformanceStore((s) => s.setTier)
  const active = getAgentModeOption(tier)

  return (
    <div className={cn('flex flex-col gap-1', compact ? 'shrink-0' : '')}>
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[9px] uppercase tracking-wide text-bl-muted/80 shrink-0">
          Run budget
        </span>
        <div
          className="inline-flex rounded-lg border border-bl-border/60 bg-bl-surface-2/40 p-0.5"
          role="group"
          aria-label="Agent mode"
        >
          {AGENT_MODE_OPTIONS.map((mode) => (
            <button
              key={mode.id}
              type="button"
              title={[
                mode.runLabel,
                'Changes execution budget only. Does not change reasoning quality.',
                ...mode.bullets.map((b) => `· ${b}`),
              ].join('\n')}
              onClick={() => setTier(mode.id as PerformanceTier)}
              className={cn(
                'px-2 py-1 rounded-md text-[10px] font-medium transition-colors whitespace-nowrap',
                tier === mode.id
                  ? 'bg-bl-accent/20 text-bl-accent'
                  : 'text-bl-muted hover:text-bl-text'
              )}
            >
              <span className="mr-0.5">{mode.icon}</span>
              {mode.label}
            </button>
          ))}
        </div>
      </div>
      {!compact && (
        <p className="text-[9px] text-bl-muted/70 leading-snug pl-0.5">
          {active.icon}{' '}
          <span className="text-bl-muted">
            {active.runLabel} — {active.hint}. Same planning and reasoning across all modes.
          </span>
        </p>
      )}
    </div>
  )
}
