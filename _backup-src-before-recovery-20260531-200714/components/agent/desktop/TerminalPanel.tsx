import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal as TerminalIcon, Plus, Trash2, Eraser, RotateCcw } from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { useDesktopStore } from '@/store/useDesktopStore'
import { getElectronAPI } from '@/lib/electron/api'
import { friendlyToolError } from '@/lib/system-tools'
import { confirmDestructiveCommand } from '@/lib/electron/safety'
import { tlog } from '@/lib/terminal-debug'
import { cn } from '@/lib/utils'

const DEFAULT_PROJECT_ID = '__default__'

interface TerminalPanelProps {
  projectId: string | null
  visible?: boolean
}

export function TerminalPanel({ projectId, visible = true }: TerminalPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const initRef = useRef(false)
  const activeIdRef = useRef<string | null>(null)
  const lastConnectedRef = useRef<string | null>(null)
  const visibleRef = useRef(visible)
  visibleRef.current = visible

  const activeTerminalId = useDesktopStore((s) => s.activeTerminalId)
  const terminalIds = useDesktopStore((s) => s.terminalIds)
  const terminalOutputSeq = useDesktopStore((s) => s.terminalOutputSeq)
  const lastTerminalWrite = useDesktopStore((s) => s.lastTerminalWrite)
  const lastTerminalExitId = useDesktopStore((s) => s.lastTerminalExitId)
  const repoPath = useDesktopStore((s) => s.repoPath)

  const [cwdLabel, setCwdLabel] = useState('')
  const [sessionRestored, setSessionRestored] = useState(false)
  const [focused, setFocused] = useState(false)
  const [sessionEnded, setSessionEnded] = useState(false)
  const addTerminal = useDesktopStore((s) => s.addTerminal)
  const setActiveTerminal = useDesktopStore((s) => s.setActiveTerminal)

  const effectiveProjectId = projectId ?? DEFAULT_PROJECT_ID

  useEffect(() => {
    activeIdRef.current = activeTerminalId
  }, [activeTerminalId])

  const replayBuffer = useCallback(async (termId: string) => {
    const api = getElectronAPI()
    const term = termRef.current
    if (!api || !term) return
    const attached = await api.attachTerminal(termId)
    if (attached.ok && attached.buffer) {
      term.write(attached.buffer)
      if (attached.buffer.length > 0) setSessionRestored(true)
    }
    if (attached.ok && attached.cwd) setCwdLabel(attached.cwd)
    if (attached.ok) setSessionEnded(!attached.alive || !!attached.exited)
  }, [])

  const connectTerminal = useCallback(
    async (termId: string) => {
      setActiveTerminal(termId)
      setSessionEnded(false)
      if (lastConnectedRef.current !== termId) {
        await replayBuffer(termId)
        lastConnectedRef.current = termId
      }
      requestAnimationFrame(() => {
        fitRef.current?.fit()
        const t = termRef.current
        if (t && t.cols >= 2 && t.rows >= 2) {
          void getElectronAPI()?.resizeTerminal(termId, t.cols, t.rows)
        }
        if (visibleRef.current) t?.focus()
      })
    },
    [replayBuffer, setActiveTerminal]
  )

  const spawnTerminal = useCallback(async () => {
    const api = getElectronAPI()
    const term = termRef.current
    if (!api || !term) return

    const cols = Math.max(term.cols || 80, 2)
    const rows = Math.max(term.rows || 24, 2)
    const res = await api.createTerminal(effectiveProjectId, cols, rows)
    if (res.ok && res.id) {
      if (!useDesktopStore.getState().terminalIds.includes(res.id)) {
        addTerminal(res.id)
      }
      if (res.cwd) setCwdLabel(res.cwd)
      if (res.usingHome && !res.reused) {
        term.writeln('\x1b[33mNo repo linked — using home directory.\x1b[0m\r\n')
      }
      await connectTerminal(res.id)
    } else {
      term.writeln(`\r\n\x1b[31m${res.error ?? 'Failed to create terminal'}\x1b[0m`)
    }
  }, [effectiveProjectId, addTerminal, connectTerminal])

  const spawnRef = useRef(spawnTerminal)
  spawnRef.current = spawnTerminal

  useEffect(() => {
    if (!containerRef.current || initRef.current) return
    initRef.current = true

    const term = new Terminal({
      theme: {
        background: '#06070a',
        foreground: '#d4d4d8',
        cursor: '#a78bfa',
        selectionBackground: 'rgba(139, 92, 246, 0.35)',
        black: '#18181b',
        brightBlack: '#52525b',
        green: '#34d399',
        yellow: '#fbbf24',
        red: '#f87171',
        blue: '#93c5fd',
        magenta: '#c4b5fd',
        cyan: '#67e8f9',
        brightGreen: '#4ade80',
        brightYellow: '#fcd34d',
        brightRed: '#fca5a5',
      },
      fontFamily: 'Menlo, "SF Mono", Monaco, monospace',
      fontSize: 12,
      lineHeight: 1.35,
      cursorBlink: true,
      scrollback: 8000,
      convertEol: true,
      disableStdin: false,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(containerRef.current)
    termRef.current = term
    fitRef.current = fit

    const onFocus = () => {
      setFocused(true)
      tlog('terminal focus')
    }
    const onBlur = () => {
      setFocused(false)
      tlog('terminal blur')
    }
    term.onKey(({ key }) => {
      tlog('terminal keypress', key)
    })
    term.onData((data) => {
      const id = activeIdRef.current
      tlog('terminal:input ipc send', { id, len: data.length, preview: data.slice(0, 24) })
      if (!id) {
        tlog('terminal:input skipped — no active session')
        return
      }
      const api = getElectronAPI()
      if (!api) return
      void (async () => {
        let res = await api.writeTerminal(id, data, { interactive: true })
        tlog('terminal:input ipc result', res)
        if (res.requiresConfirmation) {
          const line = data.replace(/\r/g, '').trim()
          const ok = await confirmDestructiveCommand(line)
          if (ok) {
            res = await api.writeTerminal(id, data, { interactive: true, confirmed: true })
          } else {
            term.writeln('\r\n\x1b[33m[blocked — confirm destructive commands manually]\x1b[0m')
            return
          }
        }
        if (!res.ok && res.error) {
          term.writeln(`\r\n\x1b[31m${friendlyToolError(res.error)}\x1b[0m\r\n`)
        }
      })()
    })

    const textarea = containerRef.current.querySelector('textarea')
    textarea?.addEventListener('focus', onFocus)
    textarea?.addEventListener('blur', onBlur)

    const ro = new ResizeObserver(() => {
      if (!visibleRef.current) return
      fit.fit()
      const id = activeIdRef.current
      const t = termRef.current
      if (id && t && t.cols >= 2 && t.rows >= 2) {
        void getElectronAPI()?.resizeTerminal(id, t.cols, t.rows)
      }
    })
    ro.observe(containerRef.current)

    return () => {
      textarea?.removeEventListener('focus', onFocus)
      textarea?.removeEventListener('blur', onBlur)
      ro.disconnect()
      term.dispose()
      termRef.current = null
      fitRef.current = null
      initRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!termRef.current) return
    void (async () => {
      const api = getElectronAPI()
      if (!api) return
      const listed = await api.listTerminals(effectiveProjectId)
      const alive = listed.ok ? listed.terminals.filter((t) => t.alive && !t.exited) : []
      const store = useDesktopStore.getState()
      for (const t of alive) {
        if (!store.terminalIds.includes(t.id)) addTerminal(t.id)
      }
      const active = store.activeTerminalId
      if (active && alive.some((t) => t.id === active)) {
        await connectTerminal(active)
        return
      }
      if (alive.length > 0) {
        await connectTerminal(alive[0].id)
        return
      }
      if (store.terminalIds.length === 0) await spawnRef.current()
    })()
  }, [effectiveProjectId, addTerminal, connectTerminal])

  useEffect(() => {
    if (!activeTerminalId || !termRef.current) return
    void connectTerminal(activeTerminalId)
  }, [activeTerminalId, connectTerminal])

  useEffect(() => {
    if (!lastTerminalWrite || lastTerminalWrite.id !== activeTerminalId) return
    termRef.current?.write(lastTerminalWrite.data)
  }, [terminalOutputSeq, lastTerminalWrite, activeTerminalId])

  useEffect(() => {
    if (!lastTerminalExitId || lastTerminalExitId !== activeTerminalId) return
    setSessionEnded(true)
    termRef.current?.writeln('\r\n\x1b[38;5;214m● session ended\x1b[0m\r\n')
  }, [lastTerminalExitId, activeTerminalId])

  useEffect(() => {
    if (!visible || !termRef.current) return
    requestAnimationFrame(() => {
      fitRef.current?.fit()
      termRef.current?.focus()
    })
  }, [visible])

  return (
    <div
      className={cn(
        'flex h-full flex-col min-h-0 bg-[#06070a]',
        !visible && 'pointer-events-none opacity-0 absolute inset-0 overflow-hidden'
      )}
      aria-hidden={!visible}
    >
      <div className="shrink-0 flex items-center gap-1.5 px-1.5 h-6 border-b border-bl-border/25 bg-[#0a0b0f]">
        <TerminalIcon className="h-3.5 w-3.5 text-violet-400 shrink-0" />
        <span
          className="font-mono text-[10px] text-bl-muted/90 truncate max-w-[160px] px-2 py-0.5 rounded-md bg-bl-surface/50 border border-bl-border/30"
          title={cwdLabel || repoPath || undefined}
        >
          {cwdLabel || repoPath || '~'}
        </span>
        {focused && visible && (
          <span className="text-[9px] text-violet-300/90 px-1.5 py-0.5 rounded border border-violet-500/25 bg-violet-500/10 shrink-0">
            Terminal focused
          </span>
        )}
        {sessionRestored && (
          <span className="text-[9px] text-emerald-400/80 px-1.5 py-0.5 rounded border border-emerald-500/20 bg-emerald-500/5 shrink-0">
            restored
          </span>
        )}
        <div className="flex items-center min-w-0 flex-1 gap-0.5 overflow-x-auto ide-tab-strip">
          {terminalIds.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTerminal(id)}
              className={cn(
                'ide-tab shrink-0 px-2 h-5 text-[10px] font-mono',
                activeTerminalId === id && 'ide-tab-active'
              )}
            >
              {id.slice(-6)}
            </button>
          ))}
          <button
            type="button"
            title="New terminal"
            onClick={() => void spawnTerminal()}
            className="shrink-0 p-1 text-bl-muted hover:text-violet-300 rounded transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <button
          type="button"
          title="Clear view"
          onClick={() => termRef.current?.clear()}
          className="p-1 text-bl-muted hover:text-bl-text rounded transition-colors"
        >
          <Eraser className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Kill session"
          onClick={async () => {
            if (activeTerminalId) {
              await getElectronAPI()?.killTerminal(activeTerminalId)
              useDesktopStore.getState().handleTerminalExit(activeTerminalId)
            }
          }}
          className="p-1 text-bl-muted hover:text-red-400 rounded transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="relative flex-1 min-h-0">
        <div
          ref={containerRef}
          className="h-full min-h-0 p-1 cursor-text"
          onMouseDown={(e) => {
            e.stopPropagation()
            termRef.current?.focus()
          }}
        />
        {sessionEnded && visible && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 pointer-events-none">
            <button
              type="button"
              className="pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
              onClick={() => {
                setSessionEnded(false)
                void spawnTerminal()
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restart terminal
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
