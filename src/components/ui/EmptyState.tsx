import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface EmptyStateProps {
  icon: LucideIcon
  title: string
  description: string
  action?: React.ReactNode
  className?: string
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center py-16 text-center', className)}>
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-bl-surface-2 border border-bl-border">
        <Icon className="h-7 w-7 text-bl-muted" />
      </div>
      <h3 className="text-lg font-semibold text-bl-text mb-2">{title}</h3>
      <p className="text-sm text-bl-muted max-w-sm mb-6">{description}</p>
      {action}
    </div>
  )
}
