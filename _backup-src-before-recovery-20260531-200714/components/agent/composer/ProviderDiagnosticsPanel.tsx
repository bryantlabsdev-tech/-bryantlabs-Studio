import { useEffect, useState } from 'react'
import { cloudProviderLabel } from '@/lib/ai/cloud-rate-limit'
import { providerErrorKindLabel } from '@/lib/ai/provider-diagnostics'
import { useAgentRunStore } from '@/store/useAgentRunStore'

export function ProviderDiagnosticsPanel() {
  const diagnostics = useAgentRunStore((s) => s.providerDiagnostics)
  const plannerParse = useAgentRunStore((s) => s.plannerParseDiagnostics)
  const [secondsLeft, setSecondsLeft] = useState(0)

  useEffect(() => {
    if (!diagnostics) return
    const tick = () => {
      const left = Math.max(0, Math.ceil((diagnostics.retryAt - Date.now()) / 1000))
      setSecondsLeft(left)
    }
    tick()
    const id = window.setInterval(tick, 500)
    return () => window.clearInterval(id)
  }, [diagnostics])

  if (!diagnostics && !plannerParse) return null

  const providerName = diagnostics ? cloudProviderLabel(diagnostics.provider) : null
  const started = diagnostics
    ? new Date(diagnostics.requestStartedAt).toLocaleTimeString()
    : null

  return (
    <div className="shrink-0 mx-1 mb-1 rounded border border-bl-border/40 bg-[#0a0b10]/90 px-2 py-1.5 space-y-2">
      {diagnostics && (
        <div className="space-y-1">
          <p className="text-[9px] font-semibold uppercase tracking-wide text-violet-300/90">
            Provider diagnostics
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[9px]">
            <dt className="text-bl-muted">Provider</dt>
            <dd className="text-bl-text font-mono">{providerName}</dd>
            <dt className="text-bl-muted">Model</dt>
            <dd className="text-bl-text font-mono truncate" title={diagnostics.model}>
              {diagnostics.model || '—'}
            </dd>
            <dt className="text-bl-muted">Request started</dt>
            <dd className="text-bl-text">{started}</dd>
            <dt className="text-bl-muted">Retry count</dt>
            <dd className="text-bl-text tabular-nums">{diagnostics.retryCount}</dd>
            <dt className="text-bl-muted">Status</dt>
            <dd className="text-amber-200">{providerErrorKindLabel(diagnostics.lastErrorKind)}</dd>
            <dt className="text-bl-muted">Last error</dt>
            <dd className="text-bl-text/90 break-words">{diagnostics.lastErrorMessage}</dd>
            {diagnostics.lastErrorKind === 'rate_limited' && (
              <>
                <dt className="text-bl-muted">Next retry</dt>
                <dd className="text-amber-200 tabular-nums">
                  {secondsLeft > 0 ? `${secondsLeft}s` : 'ready'}
                </dd>
              </>
            )}
            {diagnostics.lastResponseTimeMs != null && (
              <>
                <dt className="text-bl-muted">Response time</dt>
                <dd className="text-bl-text tabular-nums">{diagnostics.lastResponseTimeMs} ms</dd>
              </>
            )}
            {diagnostics.suggestFreeModelSwitch && diagnostics.nextFreeModelId && (
              <>
                <dt className="text-bl-muted">Suggested</dt>
                <dd className="text-violet-200 font-mono truncate" title={diagnostics.nextFreeModelId}>
                  {diagnostics.nextFreeModelId}
                </dd>
              </>
            )}
          </dl>
        </div>
      )}

      {plannerParse && (
        <div className="space-y-1 border-t border-bl-border/30 pt-1.5">
          <p className="text-[9px] font-semibold uppercase tracking-wide text-amber-300/90">
            {plannerParse.headline ?? 'Planner JSON diagnostics'}
          </p>
          {plannerParse.provider === 'groq' && (
            <p className="text-[9px] text-orange-200/90">Provider: Groq</p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[9px]">
            <dt className="text-bl-muted">Phase</dt>
            <dd className="text-bl-text capitalize">{plannerParse.phase}</dd>
            <dt className="text-bl-muted">Parse attempts</dt>
            <dd className="text-bl-text tabular-nums">{plannerParse.parseAttempts}</dd>
            <dt className="text-bl-muted">Repair used</dt>
            <dd className="text-bl-text">{plannerParse.repaired ? 'yes' : 'no'}</dd>
            {plannerParse.schemaErrors.length > 0 && (
              <>
                <dt className="text-bl-muted">Schema</dt>
                <dd className="text-red-200/90 break-words">{plannerParse.schemaErrors.join('; ')}</dd>
              </>
            )}
            {plannerParse.extractErrors.length > 0 && (
              <>
                <dt className="text-bl-muted">Extract</dt>
                <dd className="text-red-200/90 break-words">{plannerParse.extractErrors.join('; ')}</dd>
              </>
            )}
            {plannerParse.extractNotes.length > 0 && (
              <>
                <dt className="text-bl-muted">Notes</dt>
                <dd className="text-bl-muted/90 break-words">{plannerParse.extractNotes.join('; ')}</dd>
              </>
            )}
          </dl>
          <p className="text-[9px] text-bl-muted">Raw provider response</p>
          <pre className="text-[8px] text-bl-text/80 bg-black/30 rounded p-1.5 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono">
            {plannerParse.rawResponse}
          </pre>
        </div>
      )}
    </div>
  )
}
