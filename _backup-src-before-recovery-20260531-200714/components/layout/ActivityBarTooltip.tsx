import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function ActivityBarTooltip({
  label,
  children,
  side = 'right',
}: {
  label: string
  children: ReactNode
  side?: 'right' | 'left'
}) {
  return (
    <div className="group/tip relative flex items-center justify-center">
      {children}
      <span
        className={cn(
          'pointer-events-none absolute z-50 whitespace-nowrap rounded-md border border-bl-border bg-bl-surface-2 px-2 py-1 text-[11px] font-medium text-bl-text shadow-lg',
          'opacity-0 scale-95 transition-all duration-150 group-hover/tip:opacity-100 group-hover/tip:scale-100',
          side === 'right' && 'left-full ml-2 top-1/2 -translate-y-1/2',
          side === 'left' && 'right-full mr-2 top-1/2 -translate-y-1/2'
        )}
        role="tooltip"
      >
        {label}
      </span>
    </div>
  )
}
