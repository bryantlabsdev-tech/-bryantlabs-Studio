import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface WorkspaceLayoutProps {
  children: ReactNode
  className?: string
}

/** Main IDE workspace column — flat shell, no bulky rounded frame. */
export function WorkspaceLayout({ children, className }: WorkspaceLayoutProps) {
  return (
    <div className={cn('flex min-w-0 flex-1 flex-col min-h-0 bg-[#06070a]', className)}>
      {children}
    </div>
  )
}

export function WorkspacePanel({
  children,
  className,
  noPadding,
}: {
  children: ReactNode
  className?: string
  noPadding?: boolean
}) {
  return (
    <div
      className={cn(
        'flex-1 min-h-0 overflow-hidden flex flex-col ide-workspace-panel',
        !noPadding && 'p-0',
        className
      )}
    >
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col ide-workspace-surface">
        {children}
      </div>
    </div>
  )
}
