import type { PatchGenerationDebug } from '@/types/agent'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'

interface AgentPatchDebugProps {
  debug: PatchGenerationDebug[]
  errorMessage?: string | null
}

export function AgentPatchDebug({ debug, errorMessage }: AgentPatchDebugProps) {
  const [open, setOpen] = useState(true)

  if (debug.length === 0 && !errorMessage) return null

  return (
    <div className="rounded-xl border border-bl-border bg-bl-surface-2/80 text-xs">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 px-3 py-2 text-left font-semibold text-bl-muted hover:text-bl-text"
      >
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        Patch debug (raw model output)
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-3 border-t border-bl-border pt-2">
          {errorMessage && (
            <p className="text-bl-danger font-medium whitespace-pre-wrap">{errorMessage}</p>
          )}
          {debug.map((d) => (
            <div key={d.attempt} className="space-y-1">
              <p className="font-semibold text-bl-text">
                Attempt {d.attempt} {d.success ? '✓' : '✗'}
              </p>
              {d.parserErrors.length > 0 && (
                <p className="text-bl-danger">
                  Parser: {d.parserErrors.join(' · ')}
                </p>
              )}
              {d.validationErrors.length > 0 && (
                <p className="text-bl-warning">
                  Validation: {d.validationErrors.slice(0, 8).join(' · ')}
                </p>
              )}
              <details className="group">
                <summary className="cursor-pointer text-bl-accent">Parsed JSON preview</summary>
                <pre className="mt-1 p-2 rounded bg-bl-bg border border-bl-border overflow-x-auto max-h-32 font-mono text-[10px]">
                  {d.parsedPreview || '(empty)'}
                </pre>
              </details>
              <details className="group">
                <summary className="cursor-pointer text-bl-accent">Raw Ollama response</summary>
                <pre className="mt-1 p-2 rounded bg-bl-bg border border-bl-border overflow-x-auto max-h-48 font-mono text-[10px] whitespace-pre-wrap">
                  {d.rawResponse || '(empty)'}
                </pre>
              </details>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
