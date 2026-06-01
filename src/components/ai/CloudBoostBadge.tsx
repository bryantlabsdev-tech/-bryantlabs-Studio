import { Cloud, Router, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCloudBoostStore } from '@/store/useCloudBoostStore'

export function CloudBoostBadge({ className }: { className?: string }) {
  const resolution = useCloudBoostStore((s) => s.lastResolution)
  const estimate = useCloudBoostStore((s) => s.lastPromptEstimate)
  if (!resolution?.cloudBoost) return null

  const isOpenRouter = resolution.providerId === 'openrouter'
  const isGroq = resolution.providerId === 'groq'
  const isAnthropic = resolution.providerId === 'anthropic'
  const shortModel = resolution.model.split('/').pop() ?? resolution.model
  const label = isGroq
    ? 'Groq'
    : isOpenRouter
      ? 'OpenRouter'
      : isAnthropic
        ? 'Claude'
        : 'Cloud Boost'
  const tokenHint = estimate
    ? `~${estimate.estimatedTokens} tok · ${estimate.contextReason}${
        estimate.sliceReductionPercent != null && estimate.sliceReductionPercent > 0
          ? ` · files -${estimate.sliceReductionPercent}%`
          : ''
      }`
    : ''

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium',
        isGroq
          ? 'border-orange-500/35 bg-orange-500/10 text-orange-200'
          : isOpenRouter
            ? 'border-violet-500/35 bg-violet-500/10 text-violet-200'
            : isAnthropic
              ? 'border-fuchsia-500/35 bg-fuchsia-500/10 text-fuchsia-200'
              : 'border-sky-500/35 bg-sky-500/10 text-sky-200',
        className
      )}
      title={[label, resolution.model, tokenHint].filter(Boolean).join(' · ')}
    >
      {isGroq ? (
        <Zap className="h-3 w-3 shrink-0" />
      ) : isOpenRouter ? (
        <Router className="h-3 w-3 shrink-0" />
      ) : (
        <Cloud className="h-3 w-3 shrink-0" />
      )}
      {label}
      <span className="opacity-70 font-normal">· {shortModel}</span>
      {estimate ? (
        <span className="opacity-60 font-normal">
          · ~{estimate.estimatedTokens}t
          {estimate.sliceReductionPercent != null && estimate.sliceReductionPercent > 0
            ? ` · -${estimate.sliceReductionPercent}%`
            : ''}
        </span>
      ) : null}
    </span>
  )
}
