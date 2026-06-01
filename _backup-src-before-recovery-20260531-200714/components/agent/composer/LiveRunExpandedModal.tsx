import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import type { AgentRun } from '@/types/agent-run'
import type { AgentPatch } from '@/types/agent'
import type { ComposerToolStep } from '@/types/tool-loop'
import { cn } from '@/lib/utils'
import { ComposerToolStream } from '@/components/agent/composer/ComposerToolStream'
import { ComposerActivityBar } from '@/components/agent/composer/ComposerActivityBar'
import { ProviderDiagnosticsPanel } from '@/components/agent/composer/ProviderDiagnosticsPanel'
import {
  DEFAULT_LIVE_RUN_LOG_FILTERS,
  filterLiveRunStreamLog,
  filterLiveRunToolSteps,
  formatLiveRunLogText,
  type LiveRunLogFilters,
} from '@/lib/agent/format-live-run-log'
import {
  copyTextToClipboard,
  ModalCopyCloseFooter,
  ResizableRunModal,
} from '@/components/agent/composer/ResizableRunModal'
import type { AgentActivityPhase } from '@/types/tool-loop'

function FilterToggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <label
      className={cn(
        'inline-flex items-center gap-1 text-[10px] cursor-pointer select-none',
        disabled && 'opacity-40 cursor-not-allowed'
      )}
    >
      <input
        type="checkbox"
        className="rounded border-bl-border/40"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  )
}

export const LiveRunExpandedModal = memo(function LiveRunExpandedModal({
  open,
  onClose,
  activeRun,
  toolSteps,
  patches,
  agentActivityPhase,
  showRetryDebug,
  statusLabel,
}: {
  open: boolean
  onClose: () => void
  activeRun: AgentRun | null
  toolSteps: ComposerToolStep[]
  patches: AgentPatch[]
  agentActivityPhase: AgentActivityPhase
  showRetryDebug: boolean
  statusLabel: string
}) {
  const [filters, setFilters] = useState<LiveRunLogFilters>(DEFAULT_LIVE_RUN_LOG_FILTERS)
  const [copied, setCopied] = useState(false)
  const [followLive, setFollowLive] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      setFilters(DEFAULT_LIVE_RUN_LOG_FILTERS)
      setFollowLive(true)
    }
  }, [open])

  const filteredSteps = useMemo(
    () => filterLiveRunToolSteps(toolSteps, filters),
    [toolSteps, filters]
  )

  const filteredStream = useMemo(
    () => filterLiveRunStreamLog(activeRun?.streamLog ?? [], filters),
    [activeRun?.streamLog, filters]
  )

  const logText = useMemo(
    () =>
      formatLiveRunLogText({
        run: activeRun,
        toolSteps,
        patches,
        filters,
      }),
    [activeRun, toolSteps, patches, filters]
  )

  const latestSignal = useMemo(() => {
    const last = toolSteps[toolSteps.length - 1]
    return `${toolSteps.length}:${last?.id ?? ''}:${last?.status ?? ''}:${filteredStream.length}`
  }, [toolSteps, filteredStream.length])

  useEffect(() => {
    if (!open || !followLive) return
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [open, followLive, latestSignal])

  const handleCopy = useCallback(async () => {
    await copyTextToClipboard(logText)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }, [logText])

  const patchList = filters.errorsOnly ? [] : patches

  return (
    <ResizableRunModal
      open={open}
      onClose={onClose}
      title={`Live Run Log — ${statusLabel}`}
      defaultWidth={1020}
      defaultHeight={860}
      footer={
        <ModalCopyCloseFooter
          onCopy={handleCopy}
          onClose={onClose}
          copyLabel="Copy Logs"
          copied={copied}
        />
      }
    >
      <div className="flex flex-col gap-3 min-h-full">
        <div className="flex flex-wrap items-center gap-3 pb-2 border-b border-bl-border/20">
          <FilterToggle
            label="Decisions"
            checked={filters.showDecisions}
            disabled={filters.errorsOnly}
            onChange={(v) => setFilters((f) => ({ ...f, showDecisions: v }))}
          />
          <FilterToggle
            label="File edits"
            checked={filters.showFileEdits}
            disabled={filters.errorsOnly}
            onChange={(v) => setFilters((f) => ({ ...f, showFileEdits: v }))}
          />
          <FilterToggle
            label="Commands"
            checked={filters.showCommands}
            disabled={filters.errorsOnly}
            onChange={(v) => setFilters((f) => ({ ...f, showCommands: v }))}
          />
          <FilterToggle
            label="Errors only"
            checked={filters.errorsOnly}
            onChange={(v) =>
              setFilters((f) => ({
                ...f,
                errorsOnly: v,
              }))
            }
          />
          <label className="inline-flex items-center gap-1 text-[10px] cursor-pointer ml-auto">
            <input
              type="checkbox"
              className="rounded border-bl-border/40"
              checked={followLive}
              onChange={(e) => setFollowLive(e.target.checked)}
            />
            Follow live output
          </label>
        </div>

        <ComposerActivityBar phase={agentActivityPhase} className="border rounded bg-transparent" />

        <div ref={scrollRef} className="space-y-4">
          <section>
            <h3 className="text-[10px] font-semibold uppercase tracking-wide text-bl-muted mb-1.5">
              Steps ({filteredSteps.length})
            </h3>
            {filteredSteps.length > 0 ? (
              <ComposerToolStream steps={filteredSteps} embedded showRetryDebug={showRetryDebug} />
            ) : (
              <p className="text-[10px] text-bl-muted">No steps match the current filters.</p>
            )}
          </section>

          <section>
            <h3 className="text-[10px] font-semibold uppercase tracking-wide text-bl-muted mb-1.5">
              Stream log ({filteredStream.length})
            </h3>
            <pre className="text-[10px] bg-black/30 rounded p-2 whitespace-pre-wrap break-words font-mono">
              {filteredStream.map((e) => `[${e.type}] ${e.message}`).join('\n') ||
                'No stream entries'}
            </pre>
          </section>

          {patchList.length > 0 && (
            <section>
              <h3 className="text-[10px] font-semibold uppercase tracking-wide text-bl-muted mb-1.5">
                File changes ({patchList.length})
              </h3>
              <div className="space-y-1 text-[10px]">
                {patchList.map((p) => (
                  <div
                    key={p.id}
                    className="border border-bl-border/20 rounded px-2 py-1.5"
                  >
                    <p className="font-mono text-bl-text break-all">{p.path}</p>
                    <p className="text-bl-muted">{p.summary || p.reason || 'patch'}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeRun?.error && (
            <section className="flex items-start gap-2 text-red-300/90 text-[11px]">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <pre className="whitespace-pre-wrap break-words">{activeRun.error}</pre>
            </section>
          )}

          <ProviderDiagnosticsPanel />

          <div ref={endRef} className="h-1" />
        </div>
      </div>
    </ResizableRunModal>
  )
})
