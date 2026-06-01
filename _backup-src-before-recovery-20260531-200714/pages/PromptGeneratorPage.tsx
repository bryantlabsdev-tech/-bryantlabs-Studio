import { useEffect, useState } from 'react'
import { Terminal, Sparkles } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/TextArea'
import { Select } from '@/components/ui/Select'
import { CopyButton } from '@/components/ui/CopyButton'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { completeChat, AIError } from '@/lib/ai'
import { buildAssistantSystemPrompt } from '@/lib/assistant-context'

export function PromptGeneratorPage() {
  const projects = useAppStore((s) => s.projects)
  const settings = useAppStore((s) => s.settings)
  const activeProjectId = useAppStore((s) => s.activeProjectId)
  const [projectId, setProjectId] = useState(activeProjectId ?? projects[0]?.id ?? '')

  useEffect(() => {
    if (activeProjectId) setProjectId(activeProjectId)
    else if (!projectId && projects[0]) setProjectId(projects[0].id)
  }, [activeProjectId, projects, projectId])
  const [feature, setFeature] = useState('')
  const [issue, setIssue] = useState('')
  const [files, setFiles] = useState('')
  const [doNotChange, setDoNotChange] = useState('')
  const [productionReady, setProductionReady] = useState(true)
  const [output, setOutput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const project = projects.find((p) => p.id === projectId)

  async function generate() {
    if (!feature.trim() && !issue.trim()) {
      setError('Describe the feature or bug first.')
      return
    }

    setLoading(true)
    setError(null)
    setOutput('')

    const prodNote = productionReady
      ? 'Production-ready: minimal scope, match existing conventions, no over-engineering, handle errors gracefully.'
      : 'Prototype mode: speed over polish.'

    const userPrompt = `Generate a polished Cursor Agent prompt with these inputs:

Project: ${project?.name ?? 'Unknown'}
Feature/Bug: ${feature}
Current Issue: ${issue}
Files Involved: ${files || 'Not specified'}
Do NOT change: ${doNotChange || 'Nothing specified'}
${prodNote}

Output ONLY the final prompt text — ready to paste into Cursor. Include: Goal, Context, Constraints, Acceptance Criteria, Suggested files.`

    try {
      const projectForCtx =
        project ?? projects.find((p) => p.id === activeProjectId) ?? null
      const systemContent = await buildAssistantSystemPrompt({
        project: projectForCtx,
        userQuery: `${feature} ${issue} ${files}`,
        mode: 'cursor-prompt',
      })
      const result = await completeChat(
        settings,
        [
          { role: 'system', content: systemContent },
          { role: 'user', content: userPrompt },
        ],
        { mode: 'cursor-prompt' }
      )
      setOutput(result)
    } catch (err) {
      setError(err instanceof AIError ? err.message : 'Generation failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-bl-border px-4 py-4">
        <h1 className="text-lg font-semibold flex items-center gap-2">
          <Terminal className="h-5 w-5 text-bl-accent" />
          Cursor Prompt Generator
        </h1>
        <p className="text-sm text-bl-muted mt-1">
          Build agent-ready prompts with project context baked in.
        </p>
      </div>

      <div className="p-4 grid gap-4 lg:grid-cols-2 max-w-6xl mx-auto">
        <Card className="space-y-4">
          <Select
            label="Project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            options={projects.map((p) => ({ value: p.id, label: p.name }))}
          />
          <TextArea label="Feature or Bug" value={feature} onChange={(e) => setFeature(e.target.value)} rows={2} />
          <TextArea label="Current Issue" value={issue} onChange={(e) => setIssue(e.target.value)} rows={3} />
          <TextArea label="Files Involved" value={files} onChange={(e) => setFiles(e.target.value)} rows={2} placeholder="e.g. src/pages/Dashboard.tsx, supabase/migrations/..." />
          <TextArea label="What NOT to Change" value={doNotChange} onChange={(e) => setDoNotChange(e.target.value)} rows={2} />
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={productionReady}
              onChange={(e) => setProductionReady(e.target.checked)}
              className="h-4 w-4 rounded border-bl-border accent-bl-accent"
            />
            <span className="text-sm">Production-ready mode (minimal, safe diffs)</span>
          </label>
          {error && <p className="text-sm text-bl-danger">{error}</p>}
          <Button onClick={generate} disabled={loading} className="w-full">
            {loading ? <LoadingSpinner /> : <Sparkles className="h-4 w-4" />}
            Generate Prompt
          </Button>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Generated Prompt</CardTitle>
            {output && <CopyButton text={output} label="Copy prompt" />}
          </CardHeader>
          {output ? (
            <pre className="text-sm whitespace-pre-wrap rounded-lg bg-bl-surface-2 border border-bl-border p-4 max-h-[60vh] overflow-y-auto">
              {output}
            </pre>
          ) : (
            <p className="text-sm text-bl-muted py-8 text-center">
              Your Cursor prompt will appear here after generation.
            </p>
          )}
        </Card>
      </div>
    </div>
  )
}
