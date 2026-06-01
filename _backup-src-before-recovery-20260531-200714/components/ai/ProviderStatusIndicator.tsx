import { Wifi, WifiOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ProviderHealthState } from '@/lib/ai/provider-status'

export function providerStatusDotClass(state: ProviderHealthState): string {
  switch (state) {
    case 'online':
      return 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.6)]'
    case 'offline':
      return 'bg-red-400/90 shadow-[0_0_6px_rgba(248,113,113,0.45)]'
    case 'checking':
      return 'bg-amber-400 animate-pulse'
    case 'selected':
      return 'bg-bl-muted/60'
    case 'rate_limited':
      return 'bg-sky-400/90 shadow-[0_0_6px_rgba(56,189,248,0.45)] animate-pulse'
    case 'auth_issue':
      return 'bg-amber-400/80'
  }
}

export function providerStatusTextClass(state: ProviderHealthState): string {
  switch (state) {
    case 'online':
      return 'text-emerald-300/90'
    case 'offline':
      return 'text-red-300/90'
    case 'checking':
      return 'text-amber-200/90'
    case 'selected':
      return 'text-bl-muted/90'
    case 'rate_limited':
      return 'text-sky-300/90'
    case 'auth_issue':
      return 'text-amber-200/90'
  }
}

interface ProviderStatusDotProps {
  state: ProviderHealthState
  className?: string
  title?: string
}

export function ProviderStatusDot({ state, className, title }: ProviderStatusDotProps) {
  return (
    <span
      className={cn('h-2 w-2 rounded-full', providerStatusDotClass(state), className)}
      title={title}
    />
  )
}

interface ProviderStatusInlineProps {
  statusText: string
  state: ProviderHealthState
  className?: string
  title?: string
}

/** Compact label for banners — wifi icon + "[Provider] online|offline|selected". */
export function ProviderStatusInline({
  statusText,
  state,
  className,
  title,
}: ProviderStatusInlineProps) {
  const Icon = state === 'online' ? Wifi : WifiOff
  const showWifi = state === 'online' || state === 'offline'

  return (
    <span
      className={cn('inline-flex items-center gap-1', providerStatusTextClass(state), className)}
      title={title}
    >
      {showWifi && <Icon className="h-3 w-3 shrink-0" />}
      {statusText}
    </span>
  )
}
