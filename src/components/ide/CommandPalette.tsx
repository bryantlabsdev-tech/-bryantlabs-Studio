import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useCommandPaletteStore } from '@/store/useCommandPaletteStore'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { fuzzyRank } from '@/lib/ide/fuzzy-match'
import {
  buildPaletteCommands,
  buildRecentFolderCommands,
  runPaletteCommand,
  type PaletteCommand,
} from '@/lib/ide/command-definitions'
import { getRecentCommandIds } from '@/lib/ide/recent-navigation'
import { PaletteOverlay } from '@/components/ide/PaletteOverlay'
import { FuzzyHighlight } from '@/components/ide/FuzzyHighlight'
import { useEditorStore } from '@/store/useEditorStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { cn } from '@/lib/utils'

interface CommandPaletteProps {
  projectId: string | null
  onAskAboutFile?: (path: string) => void | Promise<void>
  onRescan?: () => void | Promise<void>
}

export function CommandPalette({ projectId, onAskAboutFile, onRescan }: CommandPaletteProps) {
  const open = useCommandPaletteStore((s) => s.open)
  const close = useCommandPaletteStore((s) => s.close)
  const query = useCommandPaletteStore((s) => s.query)
  const setQuery = useCommandPaletteStore((s) => s.setQuery)
  const mode = useCommandPaletteStore((s) => s.mode)
  const lineInput = useCommandPaletteStore((s) => s.lineInput)
  const setLineInput = useCommandPaletteStore((s) => s.setLineInput)
  const setMode = useCommandPaletteStore((s) => s.setMode)

  const debouncedQuery = useDebouncedValue(query, 80)
  const [idx, setIdx] = useState(0)
  const [recentCommands, setRecentCommands] = useState<PaletteCommand[]>([])
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    void buildRecentFolderCommands().then(setRecentCommands)
  }, [open])

  const allCommands = useMemo(
    () => [
      ...buildPaletteCommands(projectId, { onAskAboutFile, onRescan }),
      ...recentCommands,
    ],
    [projectId, onAskAboutFile, onRescan, recentCommands]
  )

  const recentIds = useMemo(() => getRecentCommandIds(), [open])

  const filtered = useMemo(() => {
    if (mode === 'go-to-line') return []
    const recentSet = new Set(recentIds)
    const recent = recentIds
      .map((id) => allCommands.find((c) => c.id === id))
      .filter((c): c is PaletteCommand => !!c)

    const rest = allCommands.filter((c) => !recentSet.has(c.id))
    const pool = [...recent, ...rest]

    const ranked = fuzzyRank(
      pool,
      debouncedQuery,
      (c) => `${c.label} ${c.group} ${c.keywords ?? ''}`,
      36
    )
    return ranked.map((r) => r.item)
  }, [allCommands, debouncedQuery, mode, recentIds])

  useEffect(() => setIdx(0), [debouncedQuery, open, mode])

  const runSelected = useCallback(
    (cmd: PaletteCommand) => {
      if (cmd.disabled) return
      if (cmd.id === 'go-to-line') {
        setMode('go-to-line')
        setIdx(0)
        return
      }
      runPaletteCommand(cmd)
      close()
    },
    [close, setMode]
  )

  const submitGoToLine = useCallback(() => {
    const n = parseInt(lineInput.trim(), 10)
    if (!Number.isFinite(n) || n < 1) return
    useDesktopStore.getState().setCenterTab('editor')
    useEditorStore.getState().revealLineInEditor(n)
    close()
  }, [lineInput, close])

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (mode === 'go-to-line') setMode('commands')
        else close()
        return
      }
      if (mode === 'go-to-line') {
        if (e.key === 'Enter') {
          e.preventDefault()
          submitGoToLine()
        }
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setIdx((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)))
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setIdx((i) => Math.max(i - 1, 0))
      }
      if (e.key === 'Enter' && filtered[idx]) {
        e.preventDefault()
        runSelected(filtered[idx])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, filtered, idx, mode, close, setMode, runSelected, submitGoToLine])

  if (!open) return null

  if (mode === 'go-to-line') {
    return (
      <PaletteOverlay
        open
        onClose={close}
        title="Go to line"
        placeholder="Line number…"
        query={lineInput}
        onQueryChange={setLineInput}
        footer={
          <>
            <span>↵ jump</span>
            <span>esc back</span>
          </>
        }
      >
        <p className="px-4 py-3 text-xs text-bl-muted">Enter a line number in the active file.</p>
      </PaletteOverlay>
    )
  }

  return (
    <PaletteOverlay
      open
      onClose={close}
      placeholder="Type a command…"
      query={query}
      onQueryChange={setQuery}
      inputRef={inputRef}
      footer={
        <>
          <span>↑↓ navigate</span>
          <span>↵ run</span>
          <span>esc close</span>
          <span className="ml-auto opacity-60">⌘P files</span>
        </>
      }
    >
      {filtered.length === 0 ? (
        <p className="px-4 py-6 text-sm text-bl-muted text-center">No matching commands</p>
      ) : (
        <ul>
          {filtered.map((cmd, i) => (
            <li key={cmd.id}>
              <button
                type="button"
                disabled={cmd.disabled}
                title={cmd.disabledReason}
                onClick={() => runSelected(cmd)}
                className={cn(
                  'w-full text-left px-4 py-2 text-sm flex justify-between gap-3 transition-colors',
                  cmd.disabled && 'opacity-40 cursor-not-allowed',
                  i === idx && !cmd.disabled
                    ? 'bg-bl-accent/15 text-bl-accent'
                    : 'hover:bg-bl-surface-2/80'
                )}
              >
                <FuzzyHighlight text={cmd.label} query={debouncedQuery} />
                <span className="text-[10px] text-bl-muted shrink-0 uppercase tracking-wide">
                  {cmd.group}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </PaletteOverlay>
  )
}
