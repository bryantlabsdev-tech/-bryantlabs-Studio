import { useState } from 'react'
import { Code2, Search, Lightbulb, ListOrdered, Wrench } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/TextArea'
import { CopyButton } from '@/components/ui/CopyButton'
import { MarkdownContent } from '@/components/ui/MarkdownContent'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { completeChat, AIError } from '@/lib/ai'
import { buildAssistantSystemPrompt } from '@/lib/assistant-context'

type CodeAction = 'explain' | 'bugs' | 'improve' | 'steps'

const ACTIONS: { id: CodeAction; label: string; icon: typeof Code2; prompt: string }[] = [
  {
    id: 'explain',
    label: 'Explain Code',
    icon: Search,
    prompt: 'Explain this code clearly for a senior dev. Cover purpose, flow, edge cases, and dependencies.',
  },
  {
    id: 'bugs',
    label: 'Find Bugs',
    icon: Wrench,
    prompt: 'Find bugs, logic errors, race conditions, and type issues. Rank by severity with fixes.',
  },
  {
    id: 'improve',
    label: 'Improve Code',
    icon: Lightbulb,
    prompt: 'Suggest improvements for readability, performance, and maintainability. Show before/after snippets.',
  },
  {
    id: 'steps',
    label: 'Implementation Steps',
    icon: ListOrdered,
    prompt: 'Convert this idea/code into phased implementation steps with file suggestions and acceptance criteria.',
  },
]

export function CodeHelperPage() {
  const settings = useAppStore((s) => s.settings)
  const project = useAppStore((s) => {
    const id = s.activeProjectId
    return s.projects.find((p) => p.id === id) ?? null
  })

  const [code, setCode] = useState('')
  const [context, setContext] = useState('')
  const [action, setAction] = useState<CodeAction>('explain')
  const [output, setOutput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function runAction() {
    if (!code.trim()) {
      setError('Paste code first.')
      return
    }

    setLoading(true)
    setError(null)
    setOutput('')

    const actionConfig = ACTIONS.find((a) => a.id === action)!
    const userContent = `${actionConfig.prompt}

${context ? `Additional context:\n${context}\n\n` : ''}Code:
\`\`\`
${code}
\`\`\``

    try {
      const systemContent = await buildAssistantSystemPrompt({
        project,
        userQuery: `${code}\n${context}`,
        mode: 'debug-error',
      })
      const result = await completeChat(
        settings,
        [
          { role: 'system', content: systemContent },
          { role: 'user', content: userContent },
        ],
        { mode: 'debug-error' }
      )
      setOutput(result)
    } catch (err) {
      setError(err instanceof AIError ? err.message : 'Request failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-bl-border px-4 py-4">
        <h1 className="text-lg font-semibold flex items-center gap-2">
          <Code2 className="h-5 w-5 text-bl-accent" />
          Code Helper
        </h1>
        <p className="text-sm text-bl-muted mt-1">
          Paste code, pick an action, get senior-level feedback.
        </p>
      </div>

      <div className="p-4 space-y-4 max-w-4xl mx-auto">
        <div className="flex flex-wrap gap-2">
          {ACTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setAction(id)}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium border transition-colors ${
                action === id
                  ? 'bg-bl-accent/20 border-bl-accent text-bl-accent-hover'
                  : 'border-bl-border text-bl-muted hover:text-bl-text'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        <Card className="space-y-4">
          <TextArea
            label="Paste Code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            rows={12}
            placeholder="Paste your component, hook, SQL, or error-related code…"
            className="font-mono text-xs"
          />
          <TextArea
            label="Extra Context (optional)"
            value={context}
            onChange={(e) => setContext(e.target.value)}
            rows={2}
            placeholder="Framework, expected behavior, related files…"
          />
          {error && <p className="text-sm text-bl-danger">{error}</p>}
          <Button onClick={runAction} disabled={loading}>
            {loading ? <LoadingSpinner /> : null}
            Run {ACTIONS.find((a) => a.id === action)?.label}
          </Button>
        </Card>

        {output && (
          <Card>
            <CardHeader>
              <CardTitle>Result</CardTitle>
              <CopyButton text={output} />
            </CardHeader>
            <MarkdownContent content={output} />
          </Card>
        )}
      </div>
    </div>
  )
}
