import { Cloud, HardDrive, RefreshCw, Save, Sparkles, Zap } from 'lucide-react'
import { shortOpenRouterModelId } from '@/lib/ai/openrouter-free-model-fallback'
import {
  buildProviderRecoveryView,
  isSoftProviderThrottle,
  providerDiagnosticsMatchResolvedProvider,
} from '@/lib/ai/provider-error-ux'
import { Button } from '@/components/ui/Button'
import { useAgentRunStore } from '@/store/useAgentRunStore'
import { useEffect, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'

export function shouldShowCloudRateLimitBanner(opts: {
  hasDiagnostics: boolean
  pendingStep: string | undefined
}): boolean {
  const isThrottleStep =
    opts.pendingStep === 'cloud_rate_limit' ||
    opts.pendingStep === 'gemini_rate_limit' ||
    opts.pendingStep === 'provider_error'
  return opts.hasDiagnostics && isThrottleStep
}

export function CloudRateLimitBanner() {
  const diagnostics = useAgentRunStore((s) => s.providerDiagnostics)
  const resolvedProvider = useAgentRunStore(
    (s) => s.activeRun?.activeProvider ?? s.activeRun?.resolvedProvider
  )
  const resolveCloudRateLimit = useAgentRunStore((s) => s.resolveCloudRateLimit)
  const pendingStep = useAgentRunStore((s) => s.activeRun?.pendingApproval?.stepId)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const hasDiagnostics = !!diagnostics
  const shouldRender = shouldShowCloudRateLimitBanner({ hasDiagnostics, pendingStep })

  const view = useMemo(
    () =>
      diagnostics &&
      providerDiagnosticsMatchResolvedProvider(diagnostics, resolvedProvider)
        ? buildProviderRecoveryView(diagnostics)
        : null,
    [diagnostics, resolvedProvider]
  )

  const isSoftThrottle = diagnostics
    ? isSoftProviderThrottle(diagnostics.lastErrorKind)
    : false

  useEffect(() => {
    if (!isSoftThrottle) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [isSoftThrottle])

  if (!diagnostics || !shouldRender || !view) return null

  const remainingMs = Math.max(0, diagnostics.retryAt - nowMs)
  const retryReady = remainingMs <= 0
  const remainingSec = Math.ceil(remainingMs / 1000)
  const showFreeModelBtn =
    diagnostics.suggestFreeModelSwitch && !!diagnostics.nextFreeModelId

  return (
    <div className="shrink-0 mx-1 mb-1">
      <div
        className={cn(
          'rounded-md border px-2.5 py-2 space-y-2',
          isSoftThrottle
            ? 'border-sky-500/25 bg-sky-500/[0.06]'
            : 'border-violet-500/20 bg-violet-500/[0.05]'
        )}
      >
        <div className="space-y-1">
          <p className="text-[11px] font-medium text-bl-text/95 leading-snug">
            {view.headline}
          </p>
          <ul className="text-[10px] text-bl-muted/90 space-y-0.5 list-disc pl-3.5">
            {view.guidance.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>

        {isSoftThrottle && diagnostics.isFreeModel && diagnostics.retryCount >= 2 && (
          <p className="text-[9px] text-bl-muted/80 leading-relaxed">
            Free-tier models can stay throttled for several minutes — try another free model or
            switch to Ollama.
          </p>
        )}

        <div className="flex flex-wrap gap-1">
          {isSoftThrottle && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              className="!py-0.5 !px-2 !text-[10px]"
              disabled={!retryReady}
              onClick={() => resolveCloudRateLimit('retry')}
            >
              <Cloud className="h-3 w-3 mr-0.5" />
              {retryReady ? 'Continue' : `Continue in ${remainingSec}s`}
            </Button>
          )}
          {isSoftThrottle && (
            <>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="!py-0.5 !px-2 !text-[10px]"
                onClick={() => resolveCloudRateLimit('retry_reduced')}
              >
                <Zap className="h-3 w-3 mr-0.5" />
                Retry smaller output
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="!py-0.5 !px-2 !text-[10px]"
                onClick={() => resolveCloudRateLimit('retry_lightweight')}
              >
                <Sparkles className="h-3 w-3 mr-0.5" />
                Lightweight mode
              </Button>
            </>
          )}
          {showFreeModelBtn && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="!py-0.5 !px-2 !text-[10px]"
              onClick={() => resolveCloudRateLimit('try_free_model')}
            >
              <RefreshCw className="h-3 w-3 mr-0.5" />
              Try free model
              <span className="opacity-70 ml-0.5">
                ({shortOpenRouterModelId(diagnostics.nextFreeModelId!)})
              </span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="!py-0.5 !px-2 !text-[10px]"
            onClick={() => resolveCloudRateLimit('ollama')}
          >
            <HardDrive className="h-3 w-3 mr-0.5" />
            Switch provider
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="!py-0.5 !px-2 !text-[10px]"
            onClick={() => resolveCloudRateLimit('save_later')}
          >
            <Save className="h-3 w-3 mr-0.5" />
            Save & resume later
          </Button>
        </div>
      </div>
    </div>
  )
}

/** @deprecated Use CloudRateLimitBanner */
export const GeminiRateLimitBanner = CloudRateLimitBanner
