import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuickOpenStore } from '@/store/useQuickOpenStore'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useRepoFileIndex } from '@/hooks/useRepoFileIndex'
import { fuzzyRank } from '@/lib/ide/fuzzy-match'
import { getRecentFiles, recordRecentFile } from '@/lib/ide/recent-navigation'
import { PaletteOverlay } from '@/components/ide/PaletteOverlay'
import { FuzzyHighlight } from '@/components/ide/FuzzyHighlight'
import { useEditorStore } from '@/store/useEditorStore'
import { useEditorTabPathsKey } from '@/hooks/useEditorSyncKey'
import { cn } from '@/lib/utils'

interface QuickOpenProps {
  projectId: string | null
}

interface FileCandidate {
  path: string
  boost: number
}

export function QuickOpen({ projectId }: QuickOpenProps) {
  const open = useQuickOpenStore((s) => s.open)
  const close = useQuickOpenStore((s) => s.setOpen)
  const query = useQuickOpenStore((s) => s.query)
  const setQuery = useQuickOpenStore((s) => s.setQuery)
  const debouncedQuery = useDebouncedValue(query, 80)
  const [idx, setIdx] = useState(0)

  const indexedPaths = useRepoFileIndex(projectId)
  const tabPathsKey = useEditorTabPathsKey()
  const activePath = useEditorStore((s) => s.activePath?.replace(/\\/g, '/') ?? null)

  const candidates = useMemo(() => {
    if (!projectId) return []
    const recent = getRecentFiles(projectId)
    const seen = new Set<string>()
    const list: FileCandidate[] = []

    const push = (path: string, boost: number) => {
      const norm = path.replace(/\\/g, '/')
      if (seen.has(norm)) return
      seen.add(norm)
      list.push({ path: norm, boost })
    }

    if (activePath) push(activePath, 120)
    for (const p of tabPathsKey ? tabPathsKey.split('\0') : []) push(p, 80)
    for (const p of recent) push(p, 50)
    for (const p of indexedPaths) push(p, 0)

    return list
  }, [projectId, indexedPaths, tabPathsKey, activePath])

  const filtered = useMemo(() => {
    const ranked = fuzzyRank(
      candidates,
      debouncedQuery,
      (c) => c.path,
      48
    )
    return ranked
      .map((r) => ({
        ...r.item,
        score: r.score + r.item.boost,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 40)
  }, [candidates, debouncedQuery])

  useEffect(() => setIdx(0), [debouncedQuery, open])

  const openPath = useCallback(
    async (path: string) => {
      if (!projectId) return
      recordRecentFile(projectId, path)
      await useEditorStore.getState().openFile(projectId, path)
      close(false)
    },
    [projectId, close]
  )

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        close(false)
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
        void openPath(filtered[idx].path)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, filtered, idx, close, openPath])

  if (!open) return null

  const fileName = (p: string) => p.split('/').pop() ?? p
  const dirPath = (p: string) => {
    const parts = p.split('/')
    parts.pop()
    return parts.join('/') || ''
  }

  return (
    <PaletteOverlay
      open
      onClose={() => close(false)}
      title="Quick open"
      placeholder="Search files by name…"
      query={query}
      onQueryChange={setQuery}
      footer={
        <>
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
          <span className="ml-auto opacity-60">⌘K commands</span>
        </>
      }
    >
      {!projectId ? (
        <p className="px-4 py-6 text-sm text-bl-muted text-center">
          Index a repository to search files
        </p>
      ) : filtered.length === 0 ? (
        <p className="px-4 py-6 text-sm text-bl-muted text-center">No matching files</p>
      ) : (
        <ul>
          {filtered.map((item, i) => (
            <li key={item.path}>
              <button
                type="button"
                onClick={() => void openPath(item.path)}
                className={cn(
                  'w-full text-left px-4 py-2 flex flex-col gap-0.5 transition-colors',
                  i === idx ? 'bg-bl-accent/15' : 'hover:bg-bl-surface-2/80'
                )}
              >
                <FuzzyHighlight
                  text={fileName(item.path)}
                  query={debouncedQuery}
                  className="text-sm text-bl-text font-medium"
                />
                {dirPath(item.path) && (
                  <FuzzyHighlight
                    text={dirPath(item.path)}
                    query={debouncedQuery}
                    className="text-[10px] text-bl-muted font-mono"
                  />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </PaletteOverlay>
  )
}
