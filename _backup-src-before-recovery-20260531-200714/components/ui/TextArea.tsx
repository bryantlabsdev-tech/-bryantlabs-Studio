import { forwardRef } from 'react'
import { cn } from '@/lib/utils'
import type { TextareaHTMLAttributes } from 'react'

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  /** Tighter composer / IDE density */
  compact?: boolean
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { className, label, id, compact, ...props },
  ref
) {
  return (
    <div className={cn('flex flex-col', compact ? 'gap-0.5' : 'gap-1.5')}>
      {label && (
        <label
          htmlFor={id}
          className={cn(
            'font-medium text-bl-muted',
            compact
              ? 'text-[9px] uppercase tracking-wide'
              : 'text-xs uppercase tracking-wide'
          )}
        >
          {label}
        </label>
      )}
      <textarea
        ref={ref}
        id={id}
        className={cn(
          'w-full rounded-md border border-bl-border bg-bl-surface-2 text-bl-text placeholder:text-bl-muted/60',
          'focus:outline-none focus:ring-1 focus:ring-bl-accent/35 focus:border-bl-accent/60',
          compact
            ? 'px-2 py-1.5 text-[11px] leading-snug resize-none min-h-[2.25rem] max-h-[7rem] overflow-y-auto'
            : 'px-3 py-2.5 text-sm resize-y min-h-[80px]',
          className
        )}
        {...props}
      />
    </div>
  )
})
