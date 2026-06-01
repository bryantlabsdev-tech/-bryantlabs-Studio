import type { ParsedInternalAgentSourceError } from '@/lib/agent/internal-agent-source-error'

/** Per-run tracker: same internal error twice → stop retries. */
export class InternalAgentSourceErrorTracker {
  private readonly counts = new Map<string, number>()

  occurrenceCount(parsed: ParsedInternalAgentSourceError): number {
    const sig = `${parsed.missingExport ?? ''}:${parsed.modulePath ?? ''}`
    const n = (this.counts.get(sig) ?? 0) + 1
    this.counts.set(sig, n)
    return n
  }

  shouldStopGenerationRetries(parsed: ParsedInternalAgentSourceError): boolean {
    return this.occurrenceCount(parsed) >= 2
  }
}
