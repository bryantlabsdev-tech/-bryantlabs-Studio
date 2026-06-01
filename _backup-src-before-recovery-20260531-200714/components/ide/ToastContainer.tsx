import { useToastStore } from '@/store/useToastStore'
import { cn } from '@/lib/utils'
import { X } from 'lucide-react'

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts)
  const dismiss = useToastStore((s) => s.dismiss)

  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            'rounded-lg border px-4 py-3 text-sm shadow-lg flex items-start gap-2 animate-in fade-in',
            t.kind === 'success' && 'border-bl-success/40 bg-bl-success/15 text-bl-success',
            t.kind === 'error' && 'border-bl-danger/40 bg-bl-danger/15 text-bl-danger',
            t.kind === 'warning' && 'border-bl-warning/40 bg-bl-warning/15 text-bl-warning',
            t.kind === 'info' && 'border-bl-border bg-bl-surface-2 text-bl-text'
          )}
        >
          <span className="flex-1">{t.message}</span>
          <button type="button" onClick={() => dismiss(t.id)} className="opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  )
}
