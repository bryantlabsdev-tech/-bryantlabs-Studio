import { usePerformanceStore } from '@/store/usePerformanceStore'

export function ContextFilesPreview() {
  const ranked = usePerformanceStore((s) => s.rankedFiles)
  const thinking = usePerformanceStore((s) => s.thinking)

  if (!ranked.length && !thinking) return null

  return (
    <div className="rounded-lg border border-bl-border/50 bg-bl-surface-2/30 px-2.5 py-2 text-[10px]">
      <p className="text-bl-muted mb-1">
        {thinking ? 'Selecting context…' : `Context (${ranked.length} file${ranked.length !== 1 ? 's' : ''})`}
      </p>
      {!thinking && (
        <div className="flex flex-wrap gap-1">
          {ranked.map((f) => (
            <span
              key={f.path}
              className="inline-flex max-w-full truncate rounded bg-bl-bg/80 px-1.5 py-0.5 font-mono text-bl-text/80"
              title={f.reason}
            >
              {f.path.split('/').pop()}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
