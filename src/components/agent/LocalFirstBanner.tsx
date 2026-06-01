import { HardDrive, Monitor } from 'lucide-react'
import { cn } from '@/lib/utils'
import { isElectronDesktop, getRuntimeLabel } from '@/lib/platform'
import { useAiProviderStatus } from '@/hooks/useAiProviderStatus'
import { useAppStore } from '@/store/useAppStore'
import { LOCAL_FIRST_TAGLINE } from '@/lib/local-runtime'
import { CloudBoostBadge } from '@/components/ai/CloudBoostBadge'
import { ProviderStatusInline } from '@/components/ai/ProviderStatusIndicator'
import { OLLAMA_OFFLINE_MESSAGE } from '@/lib/ollama'

export function LocalFirstBanner({ className }: { className?: string }) {
  const { statusText, state, providerId } = useAiProviderStatus(20000)
  const offlineMode = useAppStore((s) => s.settings.offlineMode)
  const desktop = isElectronDesktop()

  return (
    <div
      className={cn(
        'shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5 text-[10px] border-b',
        desktop
          ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-100/90'
          : 'border-amber-500/25 bg-amber-500/8 text-amber-100/90',
        className
      )}
    >
      <span className="inline-flex items-center gap-1 font-medium">
        <HardDrive className="h-3 w-3 shrink-0" />
        Local-first
      </span>
      <CloudBoostBadge />
      <span className="text-bl-muted/80 hidden sm:inline">{LOCAL_FIRST_TAGLINE}</span>
      <span className="inline-flex items-center gap-1 text-bl-muted/90">
        <Monitor className="h-3 w-3" />
        {getRuntimeLabel()}
      </span>
      <ProviderStatusInline
        statusText={statusText}
        state={state}
        title={
          providerId === 'ollama' && state === 'offline'
            ? OLLAMA_OFFLINE_MESSAGE
            : statusText
        }
      />
      {offlineMode && (
        <span className="text-amber-200/80">Offline mode — no npm registry</span>
      )}
      {!desktop && (
        <span className="text-amber-200 font-medium">Use npm run electron:dev for full agent</span>
      )}
    </div>
  )
}
