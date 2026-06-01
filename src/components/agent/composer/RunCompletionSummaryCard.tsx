import { memo, useMemo, useState } from 'react'
import { Check, Copy, FileCode, Terminal } from 'lucide-react'
import type { AgentRunCompletionSummary } from '@/types/agent-run'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'

async function copyToClipboard(text: string): Promise<void> {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // Fallback for environments where clipboard API is unavailable
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', 'true')
  ta.style.position = 'fixed'
  ta.style.top = '0'
  ta.style.left = '0'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  document.execCommand('copy')
  document.body.removeChild(ta)
}

function StatusPill({ status }: { status: AgentRunCompletionSummary['status'] }) {
  const { label, className } = useMemo(() => {
    switch (status) {
      case 'completed':
        return { label: 'Completed', className: 'bg-emerald-500/15 border-emerald-400/25 text-emerald-200' }
      case 'completed_with_warnings':
        return { label: 'Completed (with warnings)', className: 'bg-amber-500/15 border-amber-400/25 text-amber-200' }
      case 'completed_partial':
        return { label: 'Partial completion', className: 'bg-amber-500/15 border-amber-400/25 text-amber-200' }
      case 'verification_failed':
        return { label: 'Verification failed', className: 'bg-red-500/15 border-red-400/25 text-red-200' }
      case 'failed':
        return { label: 'Failed', className: 'bg-red-500/15 border-red-400/25 text-red-200' }
      case 'cancelled':
        return { label: 'Cancelled', className: 'bg-bl-surface-2 border-bl-border/40 text-bl-muted' }
    }
  }, [status])
  return (
    <span className={cn('inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded border', className)}>
      <Check className="h-3 w-3" />
      {label}
    </span>
  )
}

export const RunCompletionSummaryCard = memo(function RunCompletionSummaryCard({
  completion,
}: {
  completion: AgentRunCompletionSummary
}) {
  const [copied, setCopied] = useState<'' | 'summary' | 'commit'>('')

  const summary = completion.rawText
  const commit = completion.commitMessage

  const fileCount = completion.filesChanged.length
  const commands = completion.commandsRun.length ? completion.commandsRun : ['(no commands)']

  async function handleCopySummary() {
    await copyToClipboard(summary)
    setCopied('summary')
    window.setTimeout(() => setCopied(''), 1200)
  }

  async function handleCopyCommit() {
    await copyToClipboard(commit)
    setCopied('commit')
    window.setTimeout(() => setCopied(''), 1200)
  }

  const taskChecks = completion.taskVerification?.checks ?? []
  const sourceChecks = taskChecks.filter((c) => !c.id.startsWith('preview_'))
  const previewChecks = taskChecks.filter((c) => c.id.startsWith('preview_'))

  return (
    <div className="w-full rounded border border-bl-border/30 bg-[#0a0b10]/98 px-2.5 py-2 space-y-2 text-bl-text/90">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <StatusPill status={completion.status} />
          <p className="text-[11px] text-bl-muted leading-snug">
            Live summary card
          </p>
        </div>

        <div className="flex gap-1 shrink-0">
          <Button
            size="xs"
            variant="secondary"
            type="button"
            onClick={() => void handleCopySummary()}
            className="!px-2 !py-1"
            title="Copy run summary"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied === 'summary' ? 'Copied' : 'Copy summary'}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            type="button"
            onClick={() => void handleCopyCommit()}
            className="!px-2 !py-1"
            title="Copy suggested commit message"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied === 'commit' ? 'Copied' : 'Copy commit'}
          </Button>
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-[10px] uppercase text-bl-muted">What changed</p>
        <ul className="list-disc list-inside space-y-0.5 text-[10px] text-bl-muted">
          {completion.whatChanged.slice(0, 6).map((t, i) => (
            <li key={`${t}-${i}`}>{t}</li>
          ))}
        </ul>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="space-y-1">
          <p className="text-[10px] uppercase text-bl-muted flex items-center gap-1">
            <FileCode className="h-3.5 w-3.5" />
            Files changed
          </p>
          <ul className="space-y-0.5 text-[10px] text-bl-muted">
            {completion.filesChanged.length ? (
              completion.filesChanged.slice(0, 6).map((f) => (
                <li key={f.path} className="truncate">
                  {f.path}
                  {typeof f.changedLines === 'number' ? ` (±${f.changedLines} lines)` : ''}
                </li>
              ))
            ) : (
              <li>(none)</li>
            )}
            {fileCount > 6 && <li className="text-bl-muted/60">…and {fileCount - 6} more</li>}
          </ul>
        </div>

        <div className="space-y-1">
          <p className="text-[10px] uppercase text-bl-muted flex items-center gap-1">
            <Terminal className="h-3.5 w-3.5" />
            Commands run
          </p>
          <ul className="space-y-0.5 text-[10px] text-bl-muted">
            {commands.slice(0, 6).map((c) => (
              <li key={c} className="truncate">
                {c}
              </li>
            ))}
            {commands.length > 6 && <li className="text-bl-muted/60">…and {commands.length - 6} more</li>}
          </ul>
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-[10px] uppercase text-bl-muted">Technical verification</p>
        <ul className="list-disc list-inside space-y-0.5 text-[10px] text-bl-muted">
          <li>{completion.verification.buildPassed ? 'Build passed' : 'Build did not pass'}</li>
          <li>{completion.verification.devServerRunning ? 'Dev server running' : 'Dev server not running'}</li>
          <li>{completion.verification.previewUpdated ? 'Preview updated' : 'Preview not updated'}</li>
          <li>
            {completion.verification.diagnosticsClear
              ? 'Diagnostics clear'
              : `${completion.verification.errorsRemaining} error(s) remaining`}
          </li>
        </ul>
      </div>

      {sourceChecks.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] uppercase text-bl-muted">Source verification</p>
          <ul className="space-y-0.5 text-[10px] text-bl-muted">
            {sourceChecks.slice(0, 12).map((c) => (
              <li key={c.id} className="flex gap-1">
                <span className={c.passed ? 'text-emerald-400' : 'text-red-400'}>
                  {c.passed ? '✓' : '✗'}
                </span>
                <span className="truncate">{c.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {previewChecks.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] uppercase text-bl-muted">Preview verification</p>
          <ul className="space-y-0.5 text-[10px] text-bl-muted">
            {previewChecks.slice(0, 12).map((c) => (
              <li key={c.id} className="flex gap-1">
                <span className={c.passed ? 'text-emerald-400' : 'text-red-400'}>
                  {c.passed ? '✓' : '✗'}
                </span>
                <span className="truncate">{c.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {completion.approval && (
        <div className="space-y-1">
          <p className="text-[10px] uppercase text-bl-muted">Approval (Review First)</p>
          <ul className="list-disc list-inside space-y-0.5 text-[10px] text-bl-muted">
            <li>Patches approved: {completion.approval.patchesApproved}</li>
            <li>Patches rejected: {completion.approval.patchesRejected}</li>
            <li>Patches applied: {completion.approval.patchesApplied}</li>
          </ul>
        </div>
      )}

      {completion.providerSummary?.resolvedProvider && (
        <div className="space-y-1">
          <p className="text-[10px] uppercase text-bl-muted">Provider used</p>
          <ul className="list-disc list-inside space-y-0.5 text-[10px] text-bl-muted">
            <li>
              {completion.providerSummary.resolvedProvider === 'gemini'
                ? 'Gemini Cloud Boost'
                : completion.providerSummary.resolvedProvider === 'openrouter'
                  ? 'OpenRouter'
                  : completion.providerSummary.resolvedProvider === 'groq'
                    ? 'Groq'
                    : 'Local Ollama'}
            </li>
            {completion.providerSummary.resolvedModel && (
              <li>Model: {completion.providerSummary.resolvedModel}</li>
            )}
            {completion.providerSummary.routingReason && (
              <li>Reason: {completion.providerSummary.routingReason}</li>
            )}
          </ul>
        </div>
      )}

      <div className="space-y-1">
        <p className="text-[10px] uppercase text-bl-muted">Suggested next step</p>
        <ul className="list-disc list-inside space-y-0.5 text-[10px] text-bl-muted">
          {completion.suggestedActions.slice(0, 6).map((a, i) => (
            <li key={`${a}-${i}`}>{a}</li>
          ))}
        </ul>
      </div>

      <div className="space-y-1">
        <p className="text-[10px] uppercase text-bl-muted">Commit suggestion</p>
        <p className="text-[10px] text-bl-muted flex items-center gap-2">
          <span className="text-bl-text/80 font-mono">{completion.commitMessage}</span>
        </p>
      </div>
    </div>
  )
})

