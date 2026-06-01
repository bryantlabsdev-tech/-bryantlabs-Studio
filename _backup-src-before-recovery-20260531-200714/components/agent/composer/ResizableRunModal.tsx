import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/Button'

type ResizeEdge = 'se' | 'e' | 's'

export interface ResizableRunModalProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  defaultWidth?: number
  defaultHeight?: number
  minWidth?: number
  minHeight?: number
}

export const ResizableRunModal = memo(function ResizableRunModal({
  open,
  onClose,
  title,
  children,
  footer,
  defaultWidth = 960,
  defaultHeight = 780,
  minWidth = 520,
  minHeight = 360,
}: ResizableRunModalProps) {
  const [size, setSize] = useState({ width: defaultWidth, height: defaultHeight })
  const resizing = useRef<{ edge: ResizeEdge; startX: number; startY: number; w: number; h: number } | null>(
    null
  )

  useEffect(() => {
    if (open) {
      setSize({ width: defaultWidth, height: defaultHeight })
    }
  }, [open, defaultWidth, defaultHeight])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const onResizeStart = useCallback(
    (edge: ResizeEdge) => (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      resizing.current = {
        edge,
        startX: e.clientX,
        startY: e.clientY,
        w: size.width,
        h: size.height,
      }

      const onMove = (ev: MouseEvent) => {
        const r = resizing.current
        if (!r) return
        const dx = ev.clientX - r.startX
        const dy = ev.clientY - r.startY
        setSize({
          width:
            r.edge === 'se' || r.edge === 'e'
              ? Math.max(minWidth, r.w + dx)
              : r.w,
          height:
            r.edge === 'se' || r.edge === 's'
              ? Math.max(minHeight, r.h + dy)
              : r.h,
        })
      }

      const onUp = () => {
        resizing.current = null
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }

      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [size.width, size.height, minWidth, minHeight]
  )

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[220] pointer-events-none">
      <div
        className="absolute inset-0 bg-black/35 pointer-events-none"
        aria-hidden
      />
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-auto flex flex-col rounded-lg border border-violet-500/30 bg-[#0b0c12] shadow-2xl shadow-black/60 overflow-hidden"
        style={{ width: size.width, height: size.height, maxWidth: '96vw', maxHeight: '92vh' }}
        role="dialog"
        aria-modal="false"
        aria-label={title}
      >
        <header className="shrink-0 flex items-center gap-2 px-3 py-2 border-b border-bl-border/25 bg-[#0e0f16]">
          <h2 className="text-[12px] font-semibold text-violet-100/95 flex-1 truncate">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-bl-muted hover:text-bl-text hover:bg-white/5"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3">{children}</div>

        {footer && (
          <footer className="shrink-0 flex items-center justify-end gap-2 px-3 py-2 border-t border-bl-border/25 bg-[#0e0f16]">
            {footer}
          </footer>
        )}

        <div
          className="absolute right-0 top-8 bottom-8 w-1.5 cursor-ew-resize hover:bg-violet-400/30"
          onMouseDown={onResizeStart('e')}
          title="Resize width"
        />
        <div
          className="absolute left-8 right-8 bottom-0 h-1.5 cursor-ns-resize hover:bg-violet-400/30"
          onMouseDown={onResizeStart('s')}
          title="Resize height"
        />
        <div
          className={cn(
            'absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize',
            'bg-gradient-to-tl from-violet-500/40 to-transparent rounded-tl-sm'
          )}
          onMouseDown={onResizeStart('se')}
          title="Resize"
        />
      </div>
    </div>,
    document.body
  )
})

export async function copyTextToClipboard(text: string): Promise<void> {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    /* fallback */
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', 'true')
  ta.style.position = 'fixed'
  ta.style.top = '0'
  ta.style.left = '0'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  document.execCommand('copy')
  document.body.removeChild(ta)
}

export function ModalCopyCloseFooter({
  onCopy,
  onClose,
  copyLabel = 'Copy',
  copied,
}: {
  onCopy: () => void
  onClose: () => void
  copyLabel?: string
  copied?: boolean
}) {
  return (
    <>
      <Button variant="ghost" size="sm" type="button" onClick={onCopy} className="!text-[11px]">
        {copied ? 'Copied!' : copyLabel}
      </Button>
      <Button variant="ghost" size="sm" type="button" onClick={onClose} className="!text-[11px]">
        Close
      </Button>
    </>
  )
}
