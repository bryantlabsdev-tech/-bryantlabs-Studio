import { useEffect, useRef, type RefObject } from 'react'
import {
  Sparkles,
  X,
  Check,
  RotateCcw,
  Loader2,
  Square,
} from 'lucide-react'
import { useInlineAiStore } from '@/store/useInlineAiStore'
import { INLINE_AI_MODE_LABELS } from '@/lib/agent/inline-selection-edit'
import { useToastStore } from '@/store/useToastStore'
import { cn } from '@/lib/utils'

interface InlineAiWidgetProps {
  editorRef: RefObject<import('monaco-editor').editor.IStandaloneCodeEditor | null>
}

export function InlineAiWidget({ editorRef }: InlineAiWidgetProps) {
  const isOpen = useInlineAiStore((s) => s.isOpen)
  const phase = useInlineAiStore((s) => s.phase)
  const mode = useInlineAiStore((s) => s.mode)
  const anchor = useInlineAiStore((s) => s.anchor)
  const instruction = useInlineAiStore((s) => s.instruction)
  const setInstruction = useInlineAiStore((s) => s.setInstruction)
  const streamText = useInlineAiStore((s) => s.streamText)
  const selectionText = useInlineAiStore((s) => s.selectionText)
  const proposedReplacement = useInlineAiStore((s) => s.proposedReplacement)
  const error = useInlineAiStore((s) => s.error)
  const close = useInlineAiStore((s) => s.close)
  const submit = useInlineAiStore((s) => s.submit)
  const cancelStream = useInlineAiStore((s) => s.cancelStream)
  const accept = useInlineAiStore((s) => s.accept)
  const reject = useInlineAiStore((s) => s.reject)
  const tryAgain = useInlineAiStore((s) => s.tryAgain)
  const toast = useToastStore((s) => s.push)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (isOpen && phase === 'prompt' && mode !== 'explain') {
      inputRef.current?.focus()
    }
  }, [isOpen, phase, mode])

  useEffect(() => {
    if (!isOpen) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [isOpen, close])

  if (!isOpen || !anchor) return null

  const isExplain = mode === 'explain' || phase === 'explain'
  const title = INLINE_AI_MODE_LABELS[mode]

  return (
    <>
      <div
        className="fixed inset-0 z-[88] bg-black/25 backdrop-blur-[1px]"
        onClick={() => close()}
        aria-hidden
      />
      <div
        className={cn(
          'fixed z-[100] w-[min(440px,calc(100vw-1.5rem))] rounded-xl',
          'border border-indigo-500/25 bg-bl-surface/96 backdrop-blur-xl',
          'shadow-2xl shadow-indigo-950/50 ring-1 ring-indigo-400/10',
          'animate-in fade-in slide-in-from-top-1 duration-150',
          'flex flex-col overflow-hidden'
        )}
        style={{ top: anchor.top, left: anchor.left }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Inline AI"
      >
        <header className="flex items-center gap-2 px-3 py-2 border-b border-bl-border/50 bg-gradient-to-r from-bl-accent/15 to-transparent">
          <Sparkles className="h-4 w-4 text-bl-accent shrink-0 drop-shadow-[0_0_8px_rgba(129,140,248,0.5)]" />
          <span className="text-xs font-semibold text-bl-text flex-1">{title}</span>
          <span className="text-[10px] text-bl-muted hidden sm:inline">
            {selectionText.split('\n').length} lines
          </span>
          <kbd className="text-[10px] text-bl-muted font-mono px-1 rounded border border-bl-border/50">
            ⌘I
          </kbd>
          <button
            type="button"
            onClick={close}
            className="p-1 rounded text-bl-muted hover:text-bl-text hover:bg-bl-surface-2"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </header>

        {phase === 'error' && error && (
          <p className="px-3 py-2 text-xs text-bl-danger border-b border-bl-danger/20 bg-bl-danger/5">
            {error}
          </p>
        )}

        {phase === 'prompt' && mode !== 'explain' && (
          <div className="p-3 space-y-2">
            <p className="text-[10px] text-bl-muted">
              Preview streams in the editor · Enter submit · Shift+Enter newline · Esc close
            </p>
            <textarea
              ref={inputRef}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void submit()
                }
              }}
              rows={2}
              placeholder="Describe the change…"
              className="w-full resize-none rounded-lg border border-bl-border/50 bg-bl-bg/90 px-3 py-2 text-xs text-bl-text outline-none focus:border-bl-accent/60 focus:ring-1 focus:ring-bl-accent/25 placeholder:text-bl-muted/60"
            />
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!instruction.trim() && mode === 'edit'}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-bl-accent px-3 py-2 text-xs font-medium text-white hover:bg-bl-accent-hover disabled:opacity-40 transition-all shadow-[0_0_20px_rgba(99,102,241,0.25)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Generate
            </button>
          </div>
        )}

        {phase === 'streaming' && (
          <div className="p-3 space-y-2">
            <div className="flex items-center gap-2 text-xs text-bl-accent">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Streaming into editor…</span>
              <span className="inline-block w-1.5 h-3 bg-bl-accent animate-pulse ml-auto" />
            </div>
            <pre className="max-h-28 overflow-auto rounded-lg border border-indigo-500/20 bg-bl-bg/70 p-2 text-[10px] font-mono text-bl-text/80 whitespace-pre-wrap">
              {streamText.slice(-800) || ' '}
            </pre>
            <button
              type="button"
              onClick={cancelStream}
              className="flex items-center gap-1 text-[11px] text-bl-muted hover:text-bl-text"
            >
              <Square className="h-3 w-3" />
              Cancel
            </button>
          </div>
        )}

        {(phase === 'preview' || phase === 'explain') && (
          <div className="p-3 space-y-2">
            {!isExplain && (
              <p className="text-[10px] text-bl-muted flex gap-2">
                <span className="text-red-400/90">■</span> removed
                <span className="text-emerald-400/90">■</span> added in editor
              </p>
            )}
            {isExplain ? (
              <pre className="max-h-48 overflow-auto rounded-lg border border-bl-border/40 bg-bl-bg/70 p-2 text-[11px] text-bl-text whitespace-pre-wrap leading-relaxed">
                {streamText}
              </pre>
            ) : (
              <pre className="max-h-32 overflow-auto rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2 text-[10px] font-mono text-emerald-200/90 whitespace-pre-wrap">
                {(proposedReplacement ?? streamText).slice(0, 2000)}
              </pre>
            )}

            {!isExplain && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const ed = editorRef.current
                    if (!ed) return
                    void accept(ed).then((ok) => {
                      if (ok) toast('Edit applied — ⌘S to save', 'success')
                    })
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 px-3 py-1.5 text-xs font-medium hover:bg-emerald-500/30 border border-emerald-500/35 shadow-[0_0_12px_rgba(34,197,94,0.15)]"
                >
                  <Check className="h-3.5 w-3.5" />
                  Accept
                </button>
                <button
                  type="button"
                  onClick={reject}
                  className="rounded-lg px-3 py-1.5 text-xs text-bl-muted hover:bg-bl-surface-2 border border-bl-border/50"
                >
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => void tryAgain()}
                  className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs text-bl-accent hover:bg-bl-accent/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry
                </button>
              </div>
            )}

            {isExplain && (
              <button
                type="button"
                onClick={close}
                className="w-full rounded-lg border border-bl-border/50 py-1.5 text-xs text-bl-muted hover:text-bl-text"
              >
                Close
              </button>
            )}
          </div>
        )}
      </div>
    </>
  )
}
