import { useLocation, useNavigate } from 'react-router-dom'
import { Bot, Files, Settings, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useAiProviderStatus } from '@/hooks/useAiProviderStatus'
import { ProviderStatusDot } from '@/components/ai/ProviderStatusIndicator'
import { ActivityBarTooltip } from './ActivityBarTooltip'
import { isElectronDesktop } from '@/lib/platform'

type NavId = 'agent' | 'editor' | 'settings'

interface NavItem {
  id: NavId
  label: string
  path?: string
  icon: typeof Bot
  action?: () => void
}

const NAV: NavItem[] = [
  { id: 'agent', label: 'Agent', path: '/agent', icon: Bot },
  {
    id: 'editor',
    label: 'Editor',
    path: '/agent',
    icon: Files,
    action: () => {
      useDesktopStore.getState().setCenterTab('editor')
      useDesktopStore.getState().openRightPanel('explorer')
    },
  },
  {
    id: 'settings',
    label: 'Settings',
    path: '/agent',
    icon: Settings,
    action: () => {
      useDesktopStore.getState().setCenterTab('settings')
    },
  },
]

function NavButton({ item, isActive }: { item: NavItem; isActive: boolean }) {
  const navigate = useNavigate()
  const Icon = item.icon

  return (
    <ActivityBarTooltip label={item.label}>
      <button
        type="button"
        aria-label={item.label}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          item.action?.()
          if (item.path) navigate(item.path)
        }}
        className={cn(
          'relative flex h-8 w-8 items-center justify-center rounded-md transition-all duration-150',
          isActive
            ? 'text-violet-300'
            : 'text-bl-muted/80 hover:text-bl-text hover:bg-white/[0.04]'
        )}
      >
        {isActive && (
          <>
            <span className="absolute inset-y-1.5 left-0 w-[2px] rounded-r bg-violet-400 shadow-[0_0_10px_rgba(139,92,246,0.7)]" />
            <span className="absolute inset-0 rounded-md bg-violet-500/12 ring-1 ring-inset ring-violet-500/25" />
          </>
        )}
        <Icon
          className={cn(
            'h-[17px] w-[17px] relative z-[1]',
            isActive && 'drop-shadow-[0_0_6px_rgba(167,139,250,0.5)]'
          )}
        />
      </button>
    </ActivityBarTooltip>
  )
}

export function ActivityBar() {
  const location = useLocation()
  const centerTab = useDesktopStore((s) => s.centerTab)
  const { statusText, state } = useAiProviderStatus(20000)

  const onAgent = location.pathname.startsWith('/agent')
  const active: NavId = !onAgent
    ? 'agent'
    : centerTab === 'editor'
      ? 'editor'
      : centerTab === 'settings'
        ? 'settings'
        : 'agent'

  return (
    <aside
      className="ide-activity-bar flex w-10 shrink-0 flex-col items-center border-r border-bl-border/30 bg-[#050608] py-1"
      aria-label="Activity bar"
    >
      <ActivityBarTooltip label="BryantLabs Agent">
        <div className="mb-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-600 to-violet-800 shadow-[0_0_12px_rgba(139,92,246,0.35)]">
          <Zap className="h-3.5 w-3.5 text-white" />
        </div>
      </ActivityBarTooltip>

      <nav className="flex flex-col items-center gap-px">
        {NAV.map((item) => (
          <NavButton key={item.id} item={item} isActive={active === item.id} />
        ))}
      </nav>

      <div className="mt-auto flex flex-col items-center gap-1.5 pb-1">
        <ActivityBarTooltip label={statusText}>
          <ProviderStatusDot state={state} />
        </ActivityBarTooltip>
        {isElectronDesktop() && <span className="sr-only">Desktop</span>}
      </div>
    </aside>
  )
}
