import { cn } from '@/lib/utils'
import type { ButtonHTMLAttributes } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'xs' | 'sm' | 'md' | 'lg'
}

export function Button({
  className,
  variant = 'primary',
  size = 'md',
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-bl-accent/40 disabled:opacity-50 disabled:cursor-not-allowed',
        variant === 'primary' && 'bg-bl-accent text-white hover:bg-bl-accent-hover',
        variant === 'secondary' && 'bg-bl-surface-2 border border-bl-border text-bl-text hover:border-bl-muted',
        variant === 'ghost' && 'text-bl-muted hover:text-bl-text hover:bg-bl-surface-2',
        variant === 'danger' && 'bg-bl-danger/20 text-bl-danger border border-bl-danger/30 hover:bg-bl-danger/30',
        size === 'xs' && 'px-2 py-0.5 text-[10px]',
        size === 'sm' && 'px-2.5 py-1 text-[11px]',
        size === 'md' && 'px-4 py-2 text-sm',
        size === 'lg' && 'px-5 py-2.5',
        className
      )}
      disabled={disabled}
      {...props}
    >
      {children}
    </button>
  )
}
