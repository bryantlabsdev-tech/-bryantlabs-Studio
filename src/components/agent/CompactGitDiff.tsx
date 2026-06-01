import { useMemo, useState, type ReactNode } from 'react'
import type { AgentPatch, AstTargetKind } from '@/types/agent'
import { computeLineDiff } from '@/lib/agent/diff'
import { cn } from '@/lib/utils'

const TARGET_LABELS: Record<AstTargetKind, string> = {
  import: 'Import',
  function: 'Function',
  jsx: 'JSX',
  hook: 'Hook',
  export: 'Export',
  type: 'Type',
  variable: 'Variable',
  line_range: 'Lines',
  unknown: 'Edit',
}

const STRATEGY_LABELS: Record<string, string> = {
  ast: 'AST',
  find_replace: 'Find/Replace',
  line_range: 'Line range',
  append: 'Append',
  prepend: 'Prepend',
  full_file: 'Full file',
  create: 'Create',
  delete: 'Delete',
}

interface CompactGitDiffProps {
  patch: AgentPatch
  maxLines?: number
}

export function CompactGitDiff({ patch, maxLines = 48 }: CompactGitDiffProps) {
  const [expanded, setExpanded] = useState(false)
  const before = patch.beforeContent ?? ''
  const after = patch.action === 'delete' ? '' : patch.content

  const lines = useMemo(
    () => patch.diffLines ?? computeLineDiff(before, after),
    [patch.diffLines, before, after]
  )

  const changed = lines.filter((l) => l.type !== 'context').length
  const display = expanded ? lines : collapseDiff(lines, maxLines)

  const meta = patch.astMeta

  return (
    <div className="flex flex-col h-full min-h-0 text-[11px] font-mono">
      <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-2 py-1.5 border-b border-bl-border/50 bg-bl-surface/30">
        {meta && (
          <>
            <Badge variant="accent">{STRATEGY_LABELS[meta.strategy] ?? meta.strategy}</Badge>
            {meta.targetKind && (
              <Badge>{TARGET_LABELS[meta.targetKind] ?? meta.targetKind}</Badge>
            )}
            {meta.targetSymbol && (
              <span className="text-bl-muted truncate max-w-[120px]" title={meta.targetSymbol}>
                {meta.targetSymbol}
              </span>
            )}
            <span className="text-bl-muted">
              {meta.linesChanged}/{meta.linesTotal} lines · score {meta.minimalEditScore}
            </span>
          </>
        )}
        {!meta && patch.kind && (
          <Badge>{STRATEGY_LABELS[patch.kind] ?? patch.kind}</Badge>
        )}
        <span className="ml-auto text-bl-muted">{changed} changed</span>
      </div>

      <pre className="flex-1 overflow-auto p-2 leading-relaxed">
        {display.map((line, i) => (
          <div
            key={i}
            className={cn(
              'whitespace-pre-wrap break-all',
              line.type === 'add' && 'bg-green-500/15 text-green-300',
              line.type === 'remove' && 'bg-red-500/15 text-red-300',
              line.type === 'context' && 'text-bl-muted/60'
            )}
          >
            <span className="select-none opacity-60 w-4 inline-block">
              {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
            </span>
            <DiffLineContent type={line.type} content={line.content || ' '} />
          </div>
        ))}
      </pre>

      {lines.length > maxLines && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="shrink-0 text-[10px] text-bl-accent hover:underline py-1 border-t border-bl-border/40"
        >
          {expanded ? 'Collapse diff' : `Show full diff (${lines.length} lines)`}
        </button>
      )}
    </div>
  )
}

function Badge({
  children,
  variant,
}: {
  children: ReactNode
  variant?: 'accent'
}) {
  return (
    <span
      className={cn(
        'px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide',
        variant === 'accent'
          ? 'bg-bl-accent/20 text-bl-accent'
          : 'bg-bl-surface-2 text-bl-muted'
      )}
    >
      {children}
    </span>
  )
}

/** Show hunks around changes, collapse long unchanged runs */
function DiffLineContent({
  type,
  content,
}: {
  type: 'add' | 'remove' | 'context'
  content: string
}) {
  if (type === 'context' && content.includes('unchanged lines')) {
    return <span className="italic text-bl-muted/50">{content}</span>
  }
  return (
    <span
      className="diff-line-content"
      dangerouslySetInnerHTML={{ __html: highlightDiffLine(content, type) }}
    />
  )
}

/** Light syntax emphasis inside diff lines (no full parser). */
function highlightDiffLine(content: string, type: 'add' | 'remove' | 'context'): string {
  if (type === 'context') return content
  return content
    .replace(/(&)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(
      /(\b(?:import|export|from|const|let|var|function|return|if|else|class|interface|type|async|await)\b)/g,
      '<span class="text-violet-300/90">$1</span>'
    )
    .replace(/('[^']*'|"[^"]*"|`[^`]*`)/g, '<span class="text-amber-200/80">$1</span>')
    .replace(/(\/\/.*$)/gm, '<span class="text-bl-muted/50">$1</span>')
}

function collapseDiff(
  lines: { type: 'add' | 'remove' | 'context'; content: string }[],
  max: number
): { type: 'add' | 'remove' | 'context'; content: string }[] {
  if (lines.length <= max) return lines

  const indices = lines
    .map((l, i) => (l.type !== 'context' ? i : -1))
    .filter((i) => i >= 0)
  if (!indices.length) return lines.slice(0, max)

  const keep = new Set<number>()
  const ctx = 2
  for (const idx of indices) {
    for (let j = Math.max(0, idx - ctx); j <= Math.min(lines.length - 1, idx + ctx); j++) {
      keep.add(j)
    }
  }

  const sorted = [...keep].sort((a, b) => a - b)
  const out: typeof lines = []
  let last = -1
  for (const i of sorted) {
    if (last >= 0 && i - last > 1) {
      out.push({ type: 'context', content: `  … ${i - last - 1} unchanged lines …` })
    }
    out.push(lines[i])
    last = i
    if (out.length >= max) break
  }
  return out
}
