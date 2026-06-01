import { X } from 'lucide-react'
import { useEditorStore } from '@/store/useEditorStore'
import { cn } from '@/lib/utils'

export function EditorTabBar() {
  const tabs = useEditorStore((s) => s.tabs)
  const activePath = useEditorStore((s) => s.activePath)
  const setActive = useEditorStore((s) => s.setActive)
  const closeFile = useEditorStore((s) => s.closeFile)
  const isDirty = useEditorStore((s) => s.isDirty)

  if (tabs.length === 0) {
    return (
      <div className="shrink-0 h-9 border-b border-bl-border/50 flex items-center px-3 text-[11px] text-bl-muted bg-bl-surface/20">
        No files open — select from explorer
      </div>
    )
  }

  return (
    <div className="shrink-0 flex border-b border-bl-border/50 overflow-x-auto bg-[#0d0e12] scrollbar-thin">
      {tabs.map((t, tabIndex) => {
        const name = t.path.split('/').pop() ?? t.path
        const dirty = isDirty(t.path)
        const active = activePath === t.path
        const readOnly = Boolean(t.readOnly)

        return (
          <div
            key={`editor-tab:${t.path}:${tabIndex}`}
            role="tab"
            aria-selected={active}
            className={cn(
              'group flex items-center gap-1.5 pl-3 pr-1 py-2 text-xs font-mono border-r border-bl-border/40 cursor-pointer shrink-0 max-w-[220px] transition-colors',
              active
                ? 'bg-[#0a0b0f] text-bl-text border-t-2 border-t-bl-accent -mt-px'
                : 'text-bl-muted hover:bg-bl-surface/40 hover:text-bl-text'
            )}
            onClick={() => setActive(t.path)}
          >
            {dirty && (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-bl-warning shadow-[0_0_6px_rgba(245,158,11,0.5)]"
                title="Unsaved"
              />
            )}
            {!dirty && !readOnly && <span className="w-2 shrink-0" />}
            {readOnly && (
              <span className="text-[9px] uppercase text-bl-muted shrink-0" title="Read-only">
                RO
              </span>
            )}
            <span className="truncate">{name}</span>
            <button
              type="button"
              aria-label={`Close ${name}`}
              onClick={(e) => {
                e.stopPropagation()
                closeFile(t.path)
              }}
              className={cn(
                'p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity',
                active && 'opacity-70',
                'hover:bg-bl-surface-2'
              )}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
