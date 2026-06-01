import { Sparkles } from 'lucide-react'
import { useInlineCompletionStore } from '@/store/useInlineCompletionStore'
import { cn } from '@/lib/utils'

export function InlineCompletionStatus() {
  const enabled = useInlineCompletionStore((s) => s.enabled)
  const status = useInlineCompletionStore((s) => s.status)

  if (!enabled) return null

  const loading = status === 'loading'

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-[11px] font-medium tabular-nums',
        loading ? 'text-violet-300/90' : 'text-violet-400/70'
      )}
      title="AI inline completions (Tab accept · Esc dismiss)"
    >
      <Sparkles className={cn('h-3 w-3', loading && 'animate-pulse')} />
      <span className={cn(loading && 'animate-pulse')}>AI</span>
      {loading && (
        <span className="text-violet-300/60 font-normal hidden sm:inline">completing…</span>
      )}
    </span>
  )
}
