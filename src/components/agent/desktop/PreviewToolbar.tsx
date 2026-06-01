import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { childPreviewUrl } from '@/lib/dev-server-constants'

export type PreviewDevice = 'desktop' | 'tablet' | 'mobile'

interface PreviewToolbarProps {
  urlInput: string
  onUrlChange: (url: string) => void
  onNavigate: () => void
  onBack: () => void
  onForward: () => void
  onRefresh: () => void
  onOpenExternal: () => void
  device: PreviewDevice
  onDeviceChange: (d: PreviewDevice) => void
  loading?: boolean
  openExternalDisabled?: boolean
}

export function PreviewToolbar({
  urlInput,
  onUrlChange,
  onNavigate,
  onBack,
  onForward,
  onRefresh,
  onOpenExternal,
  device,
  onDeviceChange,
  loading,
  openExternalDisabled,
}: PreviewToolbarProps) {
  return (
    <div className="shrink-0 flex items-center gap-1 px-2 py-1 border-b border-bl-border/25 bg-[#0a0b0f]">
      <div className="flex items-center gap-px">
        <ToolbarIcon title="Back" onClick={onBack}>
          <ArrowLeft className="h-3 w-3" />
        </ToolbarIcon>
        <ToolbarIcon title="Forward" onClick={onForward}>
          <ArrowRight className="h-3 w-3" />
        </ToolbarIcon>
        <ToolbarIcon title="Refresh" onClick={onRefresh}>
          <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} />
        </ToolbarIcon>
      </div>

      <div className="flex flex-1 min-w-0 items-center h-6 rounded-md border border-bl-border/35 bg-[#06070a] px-2">
        <input
          type="url"
          value={urlInput}
          onChange={(e) => onUrlChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onNavigate()}
          className="flex-1 min-w-0 bg-transparent text-[11px] font-mono outline-none text-bl-text placeholder:text-bl-muted/50"
          placeholder={childPreviewUrl()}
        />
        {loading && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-violet-400" />}
      </div>

      <div className="flex items-center gap-px border border-bl-border/30 rounded-md p-px bg-[#06070a]">
        <ToolbarIcon title="Desktop" active={device === 'desktop'} onClick={() => onDeviceChange('desktop')}>
          <Monitor className="h-3 w-3" />
        </ToolbarIcon>
        <ToolbarIcon title="Tablet" active={device === 'tablet'} onClick={() => onDeviceChange('tablet')}>
          <Tablet className="h-3 w-3" />
        </ToolbarIcon>
        <ToolbarIcon title="Mobile" active={device === 'mobile'} onClick={() => onDeviceChange('mobile')}>
          <Smartphone className="h-3 w-3" />
        </ToolbarIcon>
      </div>

      <ToolbarIcon
        title={
          openExternalDisabled
            ? 'Open in browser (waiting for dev server URL)'
            : 'Open in browser'
        }
        onClick={onOpenExternal}
        disabled={openExternalDisabled}
      >
        <ExternalLink className="h-3 w-3" />
      </ToolbarIcon>
    </div>
  )
}

function ToolbarIcon({
  children,
  title,
  onClick,
  active,
  disabled,
}: {
  children: React.ReactNode
  title: string
  onClick: () => void
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex h-6 w-6 items-center justify-center rounded transition-colors',
        active ? 'bg-violet-500/15 text-violet-300' : 'text-bl-muted hover:bg-white/[0.05] hover:text-bl-text',
        disabled && 'opacity-40 pointer-events-none'
      )}
    >
      {children}
    </button>
  )
}
