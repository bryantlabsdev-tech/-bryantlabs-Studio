import { cn } from '@/lib/utils'
import type { InputHTMLAttributes } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
}

export function Input({ className, label, id, ...props }: InputProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={id} className="text-xs font-medium text-bl-muted uppercase tracking-wide">
          {label}
        </label>
      )}
      <input
        id={id}
        className={cn(
          'w-full rounded-lg border border-bl-border bg-bl-surface-2 px-3 py-2.5 text-sm text-bl-text placeholder:text-bl-muted/60',
          'focus:outline-none focus:ring-2 focus:ring-bl-accent/40 focus:border-bl-accent',
          className
        )}
        {...props}
      />
    </div>
  )
}
