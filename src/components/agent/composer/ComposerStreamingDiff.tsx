import { memo, useMemo } from 'react'
import { DiffEditor } from '@monaco-editor/react'
import type { AgentPatch } from '@/types/agent'
import { CompactGitDiff } from '@/components/agent/CompactGitDiff'
import { languageForPath } from '@/lib/ide/monaco-lang'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import {
  getConfidenceTier,
  confidenceTierClass,
  confidenceTierHint,
  confidenceTierLabel,
} from '@/lib/agent/confidence-tier'
import { computeLineDiff } from '@/lib/agent/diff'
import { cn } from '@/lib/utils'
interface ComposerStreamingDiffProps {
  patches: AgentPatch[]
  revealedPatchIds: string[]
  selectedPatchId: string | null
  onSelectPatch: (id: string) => void
  isStreaming?: boolean
  className?: string
}

export const ComposerStreamingDiff = memo(function ComposerStreamingDiff({
  patches,
  revealedPatchIds,
  selectedPatchId,
  onSelectPatch,
  isStreaming,
  className,
}: ComposerStreamingDiffProps) {
  const visible = useMemo(
    () => patches.filter((p) => revealedPatchIds.includes(p.id)),
    [patches, revealedPatchIds]
  )

  const selected =
    visible.find((p) => p.id === selectedPatchId) ?? visible[visible.length - 1] ?? null

  if (!visible.length) {
    return (
      <div
        className={cn(
          'flex flex-1 min-h-[120px] items-center justify-center rounded-md border border-dashed border-bl-border/40 bg-[#0a0b0f]/50 text-[11px] text-bl-muted ide-empty-state',
          className
        )}
      >
        {isStreaming ? (
          <div className="flex flex-col items-center gap-3 w-full max-w-xs px-4">
            <div className="composer-skeleton h-3 w-full rounded" />
            <div className="composer-skeleton h-3 w-[80%] rounded" />
            <div className="composer-skeleton h-20 w-full rounded-md" />
            <span className="flex items-center gap-2 text-[10px] text-bl-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-pulse" />
              Waiting for first edit…
            </span>
          </div>
        ) : (
          'No diffs yet — start a composer task.'
        )}
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex flex-col flex-1 min-h-0 rounded-md border border-bl-border/30 overflow-hidden bg-[#08090d] composer-diff-panel',
        className
      )}
    >
      <div className="shrink-0 flex gap-0.5 p-1 border-b border-bl-border/25 overflow-x-auto ide-tab-strip max-h-8">
        {visible.map((p) => (
          <PatchTabButton
            key={p.id}
            patch={p}
            active={selected?.id === p.id}
            onSelect={() => onSelectPatch(p.id)}
          />
        ))}
      </div>

      <div className="flex-1 min-h-0 relative flex flex-col">
        {selected && (
          <>
            <div className="shrink-0 px-2 py-1 border-b border-bl-border/20">
              <PatchReviewMeta patch={selected} />
            </div>
            <PatchDiffView patch={selected} isAnimating={!!isStreaming} className="flex-1 min-h-0" />
          </>
        )}
      </div>
    </div>
  )
})

const PatchTabButton = memo(function PatchTabButton({
  patch,
  active,
  onSelect,
}: {
  patch: AgentPatch
  active: boolean
  onSelect: () => void
}) {
  const score = patch.confidence?.score
  const tier = score != null ? getConfidenceTier(score) : null

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'shrink-0 rounded px-2 py-0.5 text-[10px] font-mono border transition-colors',
        active
          ? 'border-violet-500/40 bg-violet-500/15 text-violet-200'
          : 'border-transparent text-bl-muted hover:text-bl-text hover:bg-white/[0.04]'
      )}
    >
      {patch.path.split('/').pop()}
      {tier === 'risky' && <span className="ml-1 text-amber-400">!</span>}
    </button>
  )
})

const PatchReviewMeta = memo(function PatchReviewMeta({ patch }: { patch: AgentPatch }) {
  const before = patch.beforeContent ?? ''
  const after = patch.action === 'delete' ? '' : patch.content
  const lines = patch.diffLines ?? computeLineDiff(before, after)
  const changed = lines.filter((l) => l.type !== 'context').length
  const score = patch.confidence?.score
  const tier = score != null ? getConfidenceTier(score) : null

  return (
    <div className="flex flex-wrap items-center gap-2 text-[10px]">
      <span className="text-bl-muted font-mono truncate max-w-[140px]" title={patch.path}>
        {patch.path}
      </span>
      <span className="text-bl-muted/80 tabular-nums">{changed} lines</span>
      {score != null && tier && (
        <span
          className={cn(
            'px-1.5 py-0.5 rounded border font-medium tabular-nums',
            confidenceTierClass(tier)
          )}
          title={confidenceTierHint(tier)}
        >
          {score} · {confidenceTierLabel(tier)}
        </span>
      )}
    </div>
  )
})

const PatchDiffView = memo(function PatchDiffView({
  patch,
  isAnimating,
  className,
}: {
  patch: AgentPatch
  isAnimating?: boolean
  className?: string
}) {
  const before = patch.beforeContent ?? ''
  const fullAfter = patch.action === 'delete' ? '' : patch.content
  const debouncedAfter = useDebouncedValue(fullAfter, isAnimating ? 120 : 0)
  const after = debouncedAfter

  const preferCompact =
    patch.kind !== 'full_file' || (patch.astMeta?.minimalEditScore ?? 0) >= 50

  if (patch.action === 'create') {
    return (
      <div className={cn('overflow-auto p-2 bg-[#06070a] composer-diff-stream', className)}>
        <pre className="text-[11px] font-mono whitespace-pre-wrap text-emerald-300/90 leading-relaxed">
          {after}
        </pre>
      </div>
    )
  }

  if (preferCompact) {
    return (
      <div className={cn('overflow-hidden composer-diff-stream', className)}>
        <CompactGitDiff patch={{ ...patch, content: after }} maxLines={72} />
      </div>
    )
  }

  return (
    <div className={cn('min-h-0 composer-diff-stream', className)}>
      <DiffEditor
        height="100%"
        language={languageForPath(patch.path)}
        original={before}
        modified={after}
        theme="vs-dark"
        options={{
          readOnly: true,
          renderSideBySide: false,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          renderOverviewRuler: false,
          hideUnchangedRegions: { enabled: true, contextLineCount: 2 },
          diffWordWrap: 'on',
          fontSize: 12,
          lineHeight: 18,
          smoothScrolling: true,
        }}
      />
    </div>
  )
})
