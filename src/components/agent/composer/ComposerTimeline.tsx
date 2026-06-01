import { memo, useEffect, useMemo, useRef } from 'react'
import { Check, Circle, Loader2, X, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ComposerTimelineStep } from '@/types/composer'

const MAX_VISIBLE = 16

interface ComposerTimelineProps {
  steps: ComposerTimelineStep[]
  className?: string
}

export const ComposerTimeline = memo(function ComposerTimeline({
  steps,
  className,
}: ComposerTimelineProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const runningId = steps.find((s) => s.status === 'running')?.id ?? null

  const visibleSteps = useMemo(() => {
    if (steps.length <= MAX_VISIBLE) return steps
    const runningIdx = runningId ? steps.findIndex((s) => s.id === runningId) : -1
    if (runningIdx >= 0 && runningIdx < steps.length - MAX_VISIBLE) {
      return steps.slice(runningIdx, runningIdx + MAX_VISIBLE)
    }
    return steps.slice(-MAX_VISIBLE)
  }, [steps, runningId])

  const hiddenCount = steps.length - visibleSteps.length

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [steps.length, runningId, visibleSteps.length])

  return (
    <div className={cn('flex flex-col min-h-0', className)}>
      <p className="text-[9px] uppercase tracking-wider font-medium text-bl-muted/80 mb-1 shrink-0">
        Timeline
      </p>
      <div
        ref={scrollRef}
        className="max-h-[88px] overflow-y-auto overflow-x-hidden pr-0.5 scroll-smooth"
      >
        {hiddenCount > 0 && (
          <p className="text-[9px] text-bl-muted/60 mb-1 pl-2">{hiddenCount} earlier steps…</p>
        )}
        <ol className="space-y-px pl-0.5 border-l border-bl-border/40 ml-1 composer-step-list">
          {visibleSteps.map((step) => (
            <li
              key={step.id}
              data-running={step.status === 'running' ? 'true' : undefined}
              className={cn(
                'composer-step flex items-start gap-2 text-[11px] leading-snug rounded-r px-1.5 py-0.5 -ml-px transition-colors duration-200',
                step.status === 'pending' && 'text-bl-muted/50 composer-step-pending',
                step.status === 'running' &&
                  'text-violet-300 bg-violet-500/10 border-l-2 border-violet-400 shadow-[inset_0_0_12px_rgba(139,92,246,0.08)]',
                step.status === 'done' && 'text-bl-text/85',
                step.status === 'failed' && 'text-red-400/90',
                step.status === 'skipped' && 'text-bl-muted/50 line-through'
              )}
            >
              <StepIcon status={step.status} />
              <div className="min-w-0 flex-1">
                <span className="font-medium">{step.label}</span>
                {step.detail && (
                  <span className="block text-[10px] text-bl-muted/80 truncate" title={step.detail}>
                    {step.detail}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
})

function StepIcon({ status }: { status: ComposerTimelineStep['status'] }) {
  if (status === 'running') {
    return <Loader2 className="h-3 w-3 shrink-0 mt-0.5 animate-spin text-violet-400" />
  }
  if (status === 'done') {
    return <Check className="h-3 w-3 shrink-0 mt-0.5 text-emerald-400/90" />
  }
  if (status === 'failed') {
    return <X className="h-3 w-3 shrink-0 mt-0.5 text-red-400" />
  }
  if (status === 'skipped') {
    return <Minus className="h-3 w-3 shrink-0 mt-0.5" />
  }
  return <Circle className="h-3 w-3 shrink-0 mt-0.5 text-bl-muted/30" />
}
