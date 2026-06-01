import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight,
  FilePlus,
  FolderPlus,
  RefreshCw,
  ChevronsDownUp,
  Search,
} from 'lucide-react'
import { db } from '@/db/database'
import {
  buildFileTree,
  collectFolderPaths,
  filterTree,
  flattenVisibleTree,
  type TreeNode,
} from '@/lib/ide/file-tree'
import { getFileIcon } from '@/lib/ide/file-icons'
import { cn } from '@/lib/utils'
import { useEditorStore } from '@/store/useEditorStore'
import { useWorkingSetStore } from '@/store/useWorkingSetStore'
import { useAppStore } from '@/store/useAppStore'
import { isElectronDesktop } from '@/lib/platform'
import { getElectronAPI } from '@/lib/electron/api'
import { useToastStore } from '@/store/useToastStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { newProjectAction, openFolderAction } from '@/lib/ide/file-actions'
import { listRepoPathsFromDisk } from '@/lib/repo/list-repo-paths'

interface FileExplorerProps {
  projectId: string | null
  highlightPaths?: string[]
  onAskAboutFile?: (path: string) => void
  onRescan?: () => void | Promise<void>
}

function TreeRow({
  node,
  depth,
  expanded,
  onToggle,
  activePath,
  highlight,
  onOpen,
  onContext,
  focused,
  rowRef,
}: {
  node: TreeNode
  depth: number
  expanded: Set<string>
  onToggle: (path: string) => void
  activePath: string | null
  highlight: Set<string>
  onOpen: (path: string) => void
  onContext: (e: React.MouseEvent, node: TreeNode) => void
  focused: boolean
  rowRef?: (el: HTMLButtonElement | null) => void
}) {
  const isDir = node.type === 'dir'
  const isOpen = expanded.has(node.path)
  const { Icon, className: iconClass } = getFileIcon(node.name, isDir, isOpen)

  return (
    <button
      ref={rowRef}
      type="button"
      role="treeitem"
      aria-expanded={isDir ? isOpen : undefined}
      aria-selected={focused || activePath === node.path}
      onClick={() => (isDir ? onToggle(node.path) : onOpen(node.path))}
      onDoubleClick={(e) => {
        e.preventDefault()
        if (!isDir) onOpen(node.path)
      }}
      onContextMenu={(e) => onContext(e, node)}
      className={cn(
        'group w-full flex items-center gap-0.5 pr-1.5 text-left font-sans text-[10px] leading-4 h-[18px]',
        'hover:bg-violet-500/5',
        focused && 'bg-violet-500/10 ring-1 ring-inset ring-violet-500/30',
        activePath === node.path && 'bg-violet-500/12 text-bl-text border-l-2 border-violet-400/80',
        highlight.has(node.path) && !focused && 'text-bl-warning'
      )}
      style={{ paddingLeft: 4 + depth * 12 }}
    >
      {isDir ? (
        <ChevronRight
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-bl-muted transition-transform duration-100',
            isOpen && 'rotate-90'
          )}
        />
      ) : (
        <span className="w-3.5 shrink-0" />
      )}
      <Icon className={cn('h-3.5 w-3.5 shrink-0', iconClass)} />
      <span className="truncate flex-1 min-w-0">{node.name}</span>
    </button>
  )
}

export function FileExplorer({
  projectId,
  highlightPaths = [],
  onAskAboutFile,
  onRescan,
}: FileExplorerProps) {
  const [paths, setPaths] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [menu, setMenu] = useState<{ x: number; y: number; node: TreeNode } | null>(null)
  const [focusIndex, setFocusIndex] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef<Map<number, HTMLButtonElement>>(new Map())

  const activePath = useEditorStore((s) => s.activePath)
  const openFile = useEditorStore((s) => s.openFile)
  const addWorking = useWorkingSetStore((s) => s.add)
  const toast = useToastStore((s) => s.push)
  const repoMeta = useAppStore((s) =>
    projectId ? s.repoMetaByProject[projectId] : undefined
  )
  const rootLabel = repoMeta?.folderName ?? 'Project'

  const loadPaths = useCallback(async () => {
    if (!projectId) {
      setPaths([])
      return
    }
    const files = await db.repoFiles.where('projectId').equals(projectId).toArray()
    let unique = [...new Set(files.map((f) => f.path.replace(/\\/g, '/')))].sort()

    if (unique.length === 0 && isElectronDesktop()) {
      const listed = await listRepoPathsFromDisk(projectId)
      if (listed.ok && listed.paths.length > 0) {
        unique = listed.paths
      } else if (listed.error && !/not registered/i.test(listed.error)) {
        toast(listed.error, 'info')
      }
    }

    setPaths(unique)
  }, [projectId, toast])

  useEffect(() => {
    void loadPaths()
  }, [loadPaths])

  const tree = useMemo(() => filterTree(buildFileTree(paths), search), [paths, search])
  const highlight = useMemo(() => new Set(highlightPaths), [highlightPaths])

  const visibleRows = useMemo(
    () => flattenVisibleTree(tree, expanded),
    [tree, expanded]
  )

  useEffect(() => {
    if (tree.length > 0 && expanded.size === 0) {
      const topDirs = tree.filter((n) => n.type === 'dir').map((n) => n.path)
      setExpanded(new Set(topDirs.slice(0, 3)))
    }
  }, [tree, expanded.size])

  useEffect(() => {
    setFocusIndex((i) => Math.min(i, Math.max(0, visibleRows.length - 1)))
  }, [visibleRows.length])

  useEffect(() => {
    const el = rowRefs.current.get(focusIndex)
    el?.scrollIntoView({ block: 'nearest' })
  }, [focusIndex])

  function toggleDir(path: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  async function handleOpen(path: string) {
    if (!projectId) return
    try {
      await openFile(projectId, path)
      addWorking(path)
      useDesktopStore.getState().setCenterTab('editor')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Open failed', 'error')
    }
  }

  function handleContext(e: React.MouseEvent, node: TreeNode) {
    e.preventDefault()
    setMenu({ x: e.clientX, y: e.clientY, node })
  }

  async function ctxAction(action: string) {
    if (!menu || !projectId) return
    const { node } = menu
    setMenu(null)
    if (action === 'open' && node.type === 'file') await handleOpen(node.path)
    if (action === 'reveal' && isElectronDesktop()) {
      await getElectronAPI()?.revealInFinder(projectId, node.path)
    }
    if (action === 'copy') {
      await navigator.clipboard.writeText(node.path)
      toast('Path copied', 'success')
    }
    if (action === 'ask') onAskAboutFile?.(node.path)
  }

  async function handleRefresh() {
    if (onRescan) {
      setRefreshing(true)
      try {
        await onRescan()
        await loadPaths()
        toast('Repository refreshed', 'success')
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Refresh failed', 'error')
      } finally {
        setRefreshing(false)
      }
    } else {
      await loadPaths()
      toast('File list updated', 'success')
    }
  }

  function handleCollapseAll() {
    setExpanded(new Set())
  }

  async function handleNewFile() {
    if (!projectId || !isElectronDesktop()) {
      toast('Link repo folder in desktop app to create files', 'info')
      return
    }
    const name = window.prompt('New file path (e.g. src/example.ts)')
    if (!name?.trim()) return
    const res = await getElectronAPI()?.writeFile(projectId, name.trim(), '')
    if (res?.ok) {
      toast('File created', 'success')
      await loadPaths()
      await handleOpen(name.trim())
    } else {
      toast(res?.error ?? 'Create failed', 'error')
    }
  }

  async function handleNewFolder() {
    if (!projectId || !isElectronDesktop()) {
      toast('Link repo folder in desktop app to create folders', 'info')
      return
    }
    const name = window.prompt('New folder path (e.g. src/components)')
    if (!name?.trim()) return
    const keep = `${name.replace(/\/$/, '')}/.gitkeep`
    const res = await getElectronAPI()?.writeFile(projectId, keep, '')
    if (res?.ok) {
      toast('Folder created', 'success')
      await loadPaths()
      setExpanded((prev) => new Set([...prev, name.trim()]))
    } else {
      toast(res?.error ?? 'Create failed', 'error')
    }
  }

  function onTreeKeyDown(e: React.KeyboardEvent) {
    if (visibleRows.length === 0) return
    const row = visibleRows[focusIndex]
    if (!row) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setFocusIndex((i) => Math.min(i + 1, visibleRows.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setFocusIndex((i) => Math.max(i - 1, 0))
    } else if (e.key === 'ArrowRight' && row.node.type === 'dir') {
      e.preventDefault()
      setExpanded((prev) => new Set([...prev, row.node.path]))
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      if (row.node.type === 'dir' && expanded.has(row.node.path)) {
        setExpanded((prev) => {
          const next = new Set(prev)
          next.delete(row.node.path)
          return next
        })
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (row.node.type === 'dir') toggleDir(row.node.path)
      else void handleOpen(row.node.path)
    }
  }

  if (!projectId) {
    return (
      <p className="text-xs text-bl-muted p-3 text-center">Select a project to browse files.</p>
    )
  }

  const repoPath = useDesktopStore((s) => s.repoPath)

  if (!projectId || !repoPath) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 p-4 text-center h-full min-h-[120px]">
        <p className="text-xs text-bl-muted leading-relaxed">
          No project open — New Project or Open Folder
        </p>
        {isElectronDesktop() && (
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              className="text-[11px] px-2 py-1 rounded border border-bl-border/50 hover:bg-bl-surface-2"
              onClick={() => newProjectAction()}
            >
              New Project
            </button>
            <button
              type="button"
              className="text-[11px] px-2 py-1 rounded border border-bl-border/50 hover:bg-bl-surface-2"
              onClick={() => void openFolderAction()}
            >
              Open Folder
            </button>
          </div>
        )}
      </div>
    )
  }

  if (!repoMeta?.fileCount && paths.length === 0) {
    return (
      <p className="text-xs text-bl-muted p-3 text-center">
        Index your repo on the Repository page, or use Refresh to load from disk.
      </p>
    )
  }

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#07080c] text-[11px]">
      <div className="shrink-0 flex items-center gap-0.5 px-1 py-0 border-b border-bl-border/15">
        <ToolbarBtn title="New file" onClick={() => void handleNewFile()}>
          <FilePlus className="h-3.5 w-3.5" />
        </ToolbarBtn>
        <ToolbarBtn title="New folder" onClick={() => void handleNewFolder()}>
          <FolderPlus className="h-3.5 w-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          title="Refresh / rescan"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
        >
          <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
        </ToolbarBtn>
        <ToolbarBtn title="Collapse all" onClick={handleCollapseAll}>
          <ChevronsDownUp className="h-3.5 w-3.5" />
        </ToolbarBtn>
      </div>

      <button
        type="button"
        onClick={() => {
          if (expanded.size > 0) handleCollapseAll()
          else setExpanded(new Set(collectFolderPaths(tree)))
        }}
        className="shrink-0 flex items-center gap-1 px-2 h-5 text-[10px] font-medium text-bl-muted hover:text-bl-text hover:bg-white/[0.03] w-full text-left"
      >
        <ChevronRight
          className={cn(
            'h-3 w-3 shrink-0 transition-transform',
            expanded.size > 0 && 'rotate-90'
          )}
        />
        <span className="truncate text-bl-text normal-case font-medium">{rootLabel}</span>
      </button>

      <div className="shrink-0 px-2 pb-1">
        <div className="flex items-center gap-1 rounded border border-bl-border/40 bg-bl-surface/40 px-1.5 h-5">
          <Search className="h-3 w-3 text-bl-muted shrink-0" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter files"
            className="flex-1 bg-transparent text-[11px] outline-none placeholder:text-bl-muted/70"
          />
        </div>
      </div>

      <div
        ref={listRef}
        role="tree"
        tabIndex={0}
        onKeyDown={onTreeKeyDown}
        className="flex-1 overflow-y-auto overflow-x-hidden py-0.5 outline-none focus-visible:ring-1 focus-visible:ring-bl-accent/30"
      >
        {visibleRows.length === 0 ? (
          <p className="text-[11px] text-bl-muted px-3 py-2">No matching files</p>
        ) : (
          visibleRows.map(({ node, depth }, index) => (
            <TreeRow
              key={`${node.type}:${node.path || node.name}:${depth}`}
              node={node}
              depth={depth}
              expanded={expanded}
              onToggle={toggleDir}
              activePath={activePath}
              highlight={highlight}
              onOpen={handleOpen}
              onContext={handleContext}
              focused={focusIndex === index}
              rowRef={(el) => {
                if (el) rowRefs.current.set(index, el)
                else rowRefs.current.delete(index)
              }}
            />
          ))
        )}
      </div>

      {menu && (
        <>
          <div className="fixed inset-0 z-50" onClick={() => setMenu(null)} />
          <div
            className="fixed z-[60] min-w-[168px] rounded-md border border-bl-border bg-bl-surface shadow-xl py-1 text-xs"
            style={{ left: menu.x, top: menu.y }}
          >
            {menu.node.type === 'file' && (
              <CtxItem onClick={() => ctxAction('open')}>Open</CtxItem>
            )}
            {menu.node.type === 'file' && onAskAboutFile && (
              <CtxItem onClick={() => ctxAction('ask')}>Ask AI about file</CtxItem>
            )}
            <CtxItem onClick={() => ctxAction('copy')}>Copy path</CtxItem>
            {isElectronDesktop() && (
              <CtxItem onClick={() => ctxAction('reveal')}>Reveal in Finder</CtxItem>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function ToolbarBtn({
  children,
  title,
  onClick,
  disabled,
}: {
  children: React.ReactNode
  title: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className="flex h-[22px] w-[22px] items-center justify-center rounded text-bl-muted hover:bg-bl-surface-2 hover:text-bl-text disabled:opacity-40"
    >
      {children}
    </button>
  )
}

function CtxItem({
  children,
  onClick,
}: {
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="w-full px-3 py-1.5 text-left hover:bg-bl-accent/10 hover:text-bl-accent"
      onClick={onClick}
    >
      {children}
    </button>
  )
}
