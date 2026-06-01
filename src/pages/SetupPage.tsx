import { Link } from 'react-router-dom'
import { Cpu, Terminal, CheckCircle2, AlertCircle } from 'lucide-react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { CopyButton } from '@/components/ui/CopyButton'
import { OllamaStatusBadge } from '@/components/ollama/OllamaStatusBadge'
import { useOllama } from '@/hooks/useOllama'
import { RECOMMENDED_MODELS } from '@/lib/ollama'

const SETUP_COMMANDS = `brew install ollama
ollama pull qwen2.5-coder:3b
ollama pull llama3.2:3b
ollama serve`

const SERVE_ONLY = 'ollama serve'

export function SetupPage() {
  const { status, models, refresh, isConnected } = useOllama(8000)

  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-bl-border px-4 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <Cpu className="h-5 w-5 text-bl-accent" />
            Local AI Setup (Ollama)
          </h1>
          <OllamaStatusBadge status={status} />
        </div>
        <p className="text-sm text-bl-muted mt-1">
          BryantLabs Dev Assistant runs fully local and free — optimized for MacBook Air M1 with 8GB RAM using lightweight 3B models.
        </p>
      </div>

      <div className="p-4 space-y-4 max-w-2xl mx-auto">
        {!isConnected && (
          <div className="flex gap-3 rounded-xl border border-bl-danger/30 bg-bl-danger/10 px-4 py-3 text-sm text-bl-danger">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">Ollama is not running</p>
              <p className="mt-1 text-bl-danger/90">
                Open Terminal and run: <code className="font-mono bg-black/20 px-1 rounded">ollama serve</code>
              </p>
            </div>
          </div>
        )}

        {isConnected && (
          <div className="flex gap-3 rounded-xl border border-bl-success/30 bg-bl-success/10 px-4 py-3 text-sm text-bl-success">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <p>
              Ollama is connected at <span className="font-mono">http://localhost:11434</span>
              {models.length > 0 && ` · ${models.length} model(s) installed`}
            </p>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              First-time install
            </CardTitle>
            <CopyButton text={SETUP_COMMANDS} label="Copy all" />
          </CardHeader>
          <pre className="rounded-lg bg-bl-surface-2 border border-bl-border p-4 text-sm font-mono overflow-x-auto whitespace-pre-wrap">
            {SETUP_COMMANDS}
          </pre>
          <p className="text-xs text-bl-muted mt-3">
            Run these once in Terminal. Keep <span className="font-mono">ollama serve</span> running while you use the app (or use the Ollama menu bar app).
          </p>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recommended models (8GB RAM)</CardTitle>
          </CardHeader>
          <ul className="space-y-3 text-sm">
            {RECOMMENDED_MODELS.map((m) => {
              const installed = models.includes(m)
              const isCoding = m.includes('coder')
              return (
                <li
                  key={m}
                  className="flex items-start gap-3 rounded-lg border border-bl-border bg-bl-surface-2 p-3"
                >
                  {installed ? (
                    <CheckCircle2 className="h-4 w-4 text-bl-success shrink-0 mt-0.5" />
                  ) : (
                    <span className="h-4 w-4 rounded-full border border-bl-muted shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="font-mono font-medium">{m}</p>
                    <p className="text-bl-muted text-xs mt-0.5">
                      {isCoding
                        ? 'Default for coding, debug, SQL, refactor modes'
                        : 'General fallback for chat and business modes'}
                    </p>
                    {!installed && (
                      <p className="text-xs text-bl-warning mt-1">
                        Run: ollama pull {m}
                      </p>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <button
            type="button"
            onClick={() => refresh()}
            className="mt-3 text-xs text-bl-accent hover:underline"
          >
            Refresh model list
          </button>
        </Card>

        <Card className="space-y-2">
          <CardTitle className="text-sm">Already installed?</CardTitle>
          <p className="text-sm text-bl-muted">
            If Ollama is installed but the app shows offline, start the server:
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded-lg bg-bl-surface-2 border border-bl-border px-3 py-2 text-sm font-mono">
              {SERVE_ONLY}
            </code>
            <CopyButton text={SERVE_ONLY} />
          </div>
        </Card>

        <p className="text-sm text-bl-muted text-center pb-4">
          Then open{' '}
          <Link to="/settings" className="text-bl-accent hover:underline">
            Settings
          </Link>{' '}
          to pick your model and start chatting.
        </p>
      </div>
    </div>
  )
}
