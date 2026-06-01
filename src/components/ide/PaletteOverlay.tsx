import { memo, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface PaletteOverlayProps {
  open: boolean
  onClose: () => void
  title?: string
  placeholder: string
  query: string
  onQueryChange: (q: string) => void
  footer?: ReactNode
  children: ReactNode
  inputRef?: React.RefObject<HTMLInputElement | null>
}

export const PaletteOverlay = memo(function PaletteOverlay({
  open,
  onClose,
  title,
  placeholder,
  query,
  onQueryChange,
  footer,
  children,
  inputRef,
}: PaletteOverlayProps) {
  if (!open) return null

  return (
    <>
      <div
        className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-[2px] animate-in fade-in duration-100"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal
        className={cn(
          'fixed left-1/2 top-[12%] z-[90] w-full max-w-xl -translate-x-1/2',
          'rounded-xl border border-bl-border/80 bg-bl-surface/95 shadow-2xl shadow-indigo-950/40',
          'backdrop-blur-md overflow-hidden',
          'animate-in fade-in zoom-in-95 duration-150'
        )}
      >
        {title && (
          <p className="px-3 pt-2.5 text-[10px] font-semibold uppercase tracking-wider text-bl-muted">
            {title}
          </p>
        )}
        <input
          ref={inputRef}
          autoFocus
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={placeholder}
          className="w-full px-4 py-3 bg-transparent border-b border-bl-border/60 text-sm outline-none placeholder:text-bl-muted/70"
        />
        <div className="max-h-[min(360px,50vh)] overflow-y-auto py-1">{children}</div>
        {footer && (
          <div className="px-3 py-2 border-t border-bl-border/40 text-[10px] text-bl-muted flex gap-3">
            {footer}
          </div>
        )}
      </div>
    </>
  )
})
