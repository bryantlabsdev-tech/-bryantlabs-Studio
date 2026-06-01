import type { ReactNode } from 'react'
import { Gauge } from 'lucide-react'
import { usePerformanceStore } from '@/store/usePerformanceStore'
import { getTierConfig } from '@/lib/performance/tier'

export function PerformancePanel() {
  const tier = usePerformanceStore((s) => s.tier)
  const lastMetrics = usePerformanceStore((s) => s.lastMetrics)
  const indexBuildMs = usePerformanceStore((s) => s.indexBuildMs)
  const cacheStatus = usePerformanceStore((s) => s.cacheStatus)
  const rankedFiles = usePerformanceStore((s) => s.rankedFiles)
  const cfg = getTierConfig(tier)

  return (
    <div className="flex flex-col h-full min-h-0 text-sm">
      <div className="shrink-0 px-3 py-2 border-b border-bl-border/50 flex items-center gap-2">
        <Gauge className="h-3.5 w-3.5 text-bl-accent" />
        <span className="text-xs font-medium">Performance</span>
        <span className="ml-auto text-[10px] text-bl-muted">{cfg.label} tier</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
        <Section title="Tier limits">
          <Metric label="Context window" value={`${cfg.numCtx} tokens`} />
          <Metric label="Repo context cap" value={`${cfg.maxRepoContextChars} chars`} />
          <Metric label="Workspace cap" value={`${cfg.maxWorkspaceContextChars} chars`} />
          <Metric label="Coding temp" value={String(cfg.temperatureCoding)} />
        </Section>

        <Section title="Cache">
          <Metric label="Status" value={cacheStatus} />
          {indexBuildMs != null && (
            <Metric label="Last index build" value={`${indexBuildMs} ms`} />
          )}
        </Section>

        {lastMetrics && (
          <Section title="Last AI request">
            <Metric label="Label" value={lastMetrics.label} />
            {lastMetrics.model && <Metric label="Model" value={lastMetrics.model} mono />}
            <Metric label="Files included" value={String(lastMetrics.filesIncluded.length)} />
            {lastMetrics.durationMs != null && (
              <Metric label="Response time" value={`${lastMetrics.durationMs} ms`} />
            )}
            {lastMetrics.estimatedTokens != null && (
              <Metric label="Est. prompt tokens" value={`~${lastMetrics.estimatedTokens}`} />
            )}
            {lastMetrics.filesIncluded.length > 0 && (
              <ul className="mt-1 space-y-0.5 font-mono text-[10px] text-bl-muted">
                {lastMetrics.filesIncluded.slice(0, 8).map((p) => (
                  <li key={p} className="truncate">
                    {p}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}

        {rankedFiles.length > 0 && (
          <Section title="Ranked context (next send)">
            {rankedFiles.map((f) => (
              <div key={f.path} className="flex gap-1 text-[10px] font-mono truncate">
                <span className="text-bl-accent shrink-0">{f.score}</span>
                <span className="truncate text-bl-text/80">{f.path}</span>
              </div>
            ))}
          </Section>
        )}
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wide text-bl-muted font-semibold mb-1">{title}</p>
      <div className="space-y-1">{children}</div>
    </div>
  )
}

function Metric({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-bl-muted">{label}</span>
      <span className={mono ? 'font-mono text-bl-text/90 truncate max-w-[55%]' : 'text-bl-text/90'}>
        {value}
      </span>
    </div>
  )
}
