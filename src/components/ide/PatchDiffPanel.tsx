import { useState } from 'react'
import { DiffEditor } from '@monaco-editor/react'
import type { AgentPatch } from '@/types/agent'
import { languageForPath } from '@/lib/ide/monaco-lang'
import { PatchConfidenceBadge } from '@/components/agent/PatchConfidenceBadge'
import { CompactGitDiff } from '@/components/agent/CompactGitDiff'
import { cn } from '@/lib/utils'

interface PatchDiffPanelProps {
  patches: AgentPatch[]
  selectedId: string | null
  onSelect: (id: string) => void
  /** When true, hides inline diff (navigation-only rail). */
  navigationOnly?: boolean
}

/** Read-only patch navigation — apply/review actions live in ComposerReviewBar only. */
export function PatchDiffPanel({
  patches,
  selectedId,
  onSelect,
  navigationOnly = true,
}: PatchDiffPanelProps) {
  const selected = patches.find((p) => p.id === selectedId) ?? patches[0]
  const [diffView, setDiffView] = useState<'compact' | 'side'>('compact')

  if (patches.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-sm text-bl-muted text-center">
        Generated patches appear here for navigation. Review and apply in the Composer panel.
      </div>
    )
  }

  if (!selected) {
    return null
  }

  const before = selected.beforeContent ?? ''
  const after = selected.action === 'delete' ? '' : selected.content
  const preferCompact =
    selected.kind !== 'full_file' || (selected.astMeta?.minimalEditScore ?? 0) >= 50

  return (
    <div className="flex h-full flex-col min-h-0">
      <div className="border-b border-bl-border/25 p-2 shrink-0 space-y-2">
        <p className="text-[10px] text-bl-muted leading-snug">
          Select a file to preview. Accept or reject changes in the Composer review bar.
        </p>
        <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
          {patches.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelect(p.id)}
              className={cn(
                'rounded px-2 py-1 text-xs font-mono border truncate max-w-full transition-colors',
                selected.id === p.id
                  ? 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                  : 'border-bl-border/40 hover:bg-white/[0.04] text-bl-muted',
                p.uncertain && 'border-amber-500/40 text-amber-200/90'
              )}
            >
              {p.confidence != null && (
                <span className="mr-1 tabular-nums opacity-80">{p.confidence.score}</span>
              )}
              {p.path.split('/').pop()}
            </button>
          ))}
        </div>
      </div>

      {!navigationOnly && (
        <>
          <div className="shrink-0 px-3 py-2 space-y-1 border-b border-bl-border/25">
            {selected.confidence && (
              <PatchConfidenceBadge confidence={selected.confidence} compact />
            )}
            <p className="text-xs font-mono font-semibold truncate">{selected.path}</p>
            <p className="text-xs text-bl-muted">{selected.summary}</p>
            <div className="flex rounded-md border border-bl-border/40 overflow-hidden text-[10px] w-fit">
              <button
                type="button"
                onClick={() => setDiffView('compact')}
                className={cn(
                  'px-2 py-0.5',
                  diffView === 'compact' ? 'bg-violet-500/20 text-violet-300' : 'text-bl-muted'
                )}
              >
                Compact
              </button>
              <button
                type="button"
                onClick={() => setDiffView('side')}
                className={cn(
                  'px-2 py-0.5',
                  diffView === 'side' ? 'bg-violet-500/20 text-violet-300' : 'text-bl-muted'
                )}
              >
                Side-by-side
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 opacity-90 pointer-events-none">
            {selected.action === 'create' ? (
              <div className="h-full overflow-auto p-2">
                <pre className="text-xs font-mono whitespace-pre-wrap">{after.slice(0, 8000)}</pre>
              </div>
            ) : diffView === 'compact' && preferCompact ? (
              <CompactGitDiff patch={selected} />
            ) : (
              <DiffEditor
                height="100%"
                language={languageForPath(selected.path)}
                original={before}
                modified={after}
                theme="vs-dark"
                options={{
                  readOnly: true,
                  renderSideBySide: diffView === 'side',
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                }}
              />
            )}
          </div>
        </>
      )}

      {navigationOnly && (
        <div className="flex-1 flex items-center justify-center p-4 text-center">
          <p className="text-[11px] text-bl-muted max-w-[200px]">
            <span className="font-mono text-violet-300/90">{selected.path.split('/').pop()}</span>
            <br />
            <span className="mt-1 inline-block">Open the Agent tab for the full Monaco diff.</span>
          </p>
        </div>
      )}
    </div>
  )
}
