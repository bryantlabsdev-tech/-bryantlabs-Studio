import { memo, useEffect, useRef } from 'react'
import { Brain } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ComposerReasoningProps {
  items: string[]
  className?: string
}

export const ComposerReasoning = memo(function ComposerReasoning({
  items,
  className,
}: ComposerReasoningProps) {
  const scrollRef = useRef<HTMLUListElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [items.length, items[items.length - 1]])

  if (!items.length) return null

  const visible = items.slice(-8)

  return (
    <div
      className={cn(
        'flex flex-col min-h-0 rounded-md border border-bl-border/25 bg-[#0a0b0f]/60 px-2 py-1.5',
        className
      )}
    >
      <p className="text-[9px] uppercase tracking-wider font-medium text-bl-muted/80 flex items-center gap-1 shrink-0">
        <Brain className="h-2.5 w-2.5 text-violet-400/80" />
        Reasoning
      </p>
      <ul
        ref={scrollRef}
        className="mt-0.5 space-y-0.5 max-h-[72px] overflow-y-auto scroll-smooth composer-reasoning-list"
      >
        {visible.map((item, i) => (
          <li
            key={`${i}-${item.slice(0, 32)}`}
            className="text-[10px] text-bl-muted/90 flex gap-1.5 leading-snug composer-reasoning-item"
          >
            <span className="text-violet-400/60 shrink-0 select-none">•</span>
            <span className="line-clamp-2">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
})
