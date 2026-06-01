import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'

const COLLAPSED_KEY = 'bl-composer-input-collapsed'
const MAX_LINES = 6
const LINE_PX = 17
const PAD_Y = 12

function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

function persistCollapsed(v: boolean): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, v ? '1' : '0')
  } catch {
    /* ignore */
  }
}

export interface ComposerTaskInputProps {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onEscape?: () => void
  placeholder?: string
  disabled?: boolean
  className?: string
}

/** Compact Cursor-style prompt: 1 line default, grows to ~6 lines, chevron collapse. */
export function ComposerTaskInput({
  value,
  onChange,
  onSubmit,
  onEscape,
  placeholder = 'Describe a change — @src/App.tsx to target files',
  disabled,
  className,
}: ComposerTaskInputProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [collapsed, setCollapsed] = useState(loadCollapsed)
  const maxHeight = LINE_PX * MAX_LINES + PAD_Y
  const minHeight = LINE_PX + PAD_Y

  const syncHeight = useCallback(() => {
    const el = ref.current
    if (!el || collapsed) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(Math.max(el.scrollHeight, minHeight), maxHeight)}px`
  }, [collapsed, maxHeight, minHeight])

  useLayoutEffect(() => {
    syncHeight()
  }, [value, collapsed, syncHeight])

  useLayoutEffect(() => {
    if (value.trim() && collapsed) {
      setCollapsed(false)
      persistCollapsed(false)
    }
  }, [value, collapsed])

  function toggleCollapsed() {
    const next = !collapsed
    setCollapsed(next)
    persistCollapsed(next)
  }

  const showCollapsedChrome = collapsed && !value.trim()

  return (
    <div className={cn('flex gap-1 items-end w-full', className)}>
      <div className="flex-1 min-w-0">
        {showCollapsedChrome ? (
          <button
            type="button"
            disabled={disabled}
            onClick={toggleCollapsed}
            className={cn(
              'w-full text-left rounded-md border border-bl-border/40 bg-[#0a0b0f] px-2 py-1.5',
              'text-[11px] text-bl-muted/70 hover:text-bl-muted hover:border-bl-border/60 transition-colors'
            )}
          >
            {placeholder}
          </button>
        ) : (
          <textarea
            ref={ref}
            rows={1}
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                onSubmit()
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                onEscape?.()
              }
            }}
            className={cn(
              'w-full rounded-md border border-bl-border/40 bg-[#0a0b0f] text-bl-text',
              'px-2 py-1.5 text-[11px] leading-snug resize-none overflow-y-auto',
              'placeholder:text-bl-muted/55 focus:outline-none focus:ring-1 focus:ring-violet-500/30 focus:border-violet-500/40',
              'transition-[height] duration-75 ease-out'
            )}
            style={{
              minHeight,
              maxHeight,
              height: minHeight,
            }}
          />
        )}
      </div>
      <button
        type="button"
        title={collapsed ? 'Expand prompt' : 'Collapse prompt'}
        onClick={toggleCollapsed}
        className="shrink-0 p-1 rounded text-bl-muted hover:text-bl-text hover:bg-white/5 mb-0.5"
      >
        {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>
    </div>
  )
}
