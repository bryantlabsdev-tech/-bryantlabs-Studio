import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  FolderGit2,
  FolderOpen,
  RefreshCw,
  Trash2,
  Search,
  AlertCircle,
  Network,
} from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { RepoTraceTools } from '@/components/repo/RepoTraceTools'
import { searchRepoIndex } from '@/lib/repo/search'
import { buildRepoReasoningContext } from '@/lib/repo/reasoning'
import type { RepoSearchHit, RepoTraceMode } from '@/types/repo'

export function RepositoryPage() {
  const projects = useAppStore((s) => s.projects)
  const activeProjectId = useAppStore((s) => s.activeProjectId)
  const setActiveProject = useAppStore((s) => s.setActiveProject)
  const repoMetaByProject = useAppStore((s) => s.repoMetaByProject)
  const repoScanCount = useAppStore((s) => s.repoScanCount)
  const selectRepoFolder = useAppStore((s) => s.selectRepoFolder)
  const rescanRepo = useAppStore((s) => s.rescanRepo)
  const disconnectRepo = useAppStore((s) => s.disconnectRepo)

  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<RepoSearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const [traceMode, setTraceMode] = useState<RepoTraceMode>('related')
  const [tracePreview, setTracePreview] = useState<string | null>(null)
  const [tracing, setTracing] = useState(false)

  const projectId = activeProjectId ?? projects[0]?.id
  const project = projects.find((p) => p.id === projectId)
  const meta = projectId ? repoMetaByProject[projectId] : undefined
  const scanning = repoScanCount !== null

  async function handleSelectFolder() {
    if (!projectId) return
    setError(null)
    try {
      await selectRepoFolder(projectId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to index folder')
    }
  }

  async function handleRescan() {
    if (!projectId) return
    setError(null)
    try {
      await rescanRepo(projectId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rescan failed')
    }
  }

  async function handleDisconnect() {
    if (!projectId) return
    const ok = window.confirm('Remove repository index for this project?')
    if (!ok) return
    await disconnectRepo(projectId)
    setSearchResults([])
    setTracePreview(null)
  }

  async function handleTestSearch() {
    if (!projectId || !searchQuery.trim()) return
    setSearching(true)
    try {
      const hits = await searchRepoIndex(projectId, searchQuery)
      setSearchResults(hits)
    } finally {
      setSearching(false)
    }
  }

  async function handleTracePreview() {
    if (!projectId || !searchQuery.trim()) return
    setTracing(true)
    setTracePreview(null)
    try {
      const result = await buildRepoReasoningContext(projectId, searchQuery, 'ask-repo', {
        traceMode,
      })
      setTracePreview(result?.markdown ?? 'No analysis available — rescan the repo first.')
    } catch (e) {
      setTracePreview(e instanceof Error ? e.message : 'Analysis failed')
    } finally {
      setTracing(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-bl-border px-4 py-4">
        <h1 className="text-lg font-semibold flex items-center gap-2">
          <FolderGit2 className="h-5 w-5 text-bl-accent" />
          Local Repository
        </h1>
        <p className="text-sm text-bl-muted mt-1">
          Indexes source files, builds an import graph, and traces component/hook/service
          relationships for deeper answers.
        </p>
      </div>

      <div className="p-4 space-y-4 max-w-3xl mx-auto">
        <Card className="space-y-4">
          <CardHeader>
            <CardTitle>Project</CardTitle>
          </CardHeader>
          <div className="flex flex-wrap gap-2">
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setActiveProject(p.id)}
                className={`rounded-lg px-3 py-2 text-sm border transition-colors ${
                  p.id === projectId
                    ? 'border-bl-accent bg-bl-accent/15 text-bl-accent-hover'
                    : 'border-bl-border text-bl-muted hover:bg-bl-surface-2'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
        </Card>

        {error && (
          <div className="flex gap-2 rounded-lg border border-bl-danger/30 bg-bl-danger/10 px-3 py-2 text-sm text-bl-danger">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <Card className="space-y-4">
          <CardHeader>
            <CardTitle>
              {meta?.folderName ?? 'No folder selected'}
              {project && ` · ${project.name}`}
            </CardTitle>
          </CardHeader>

          {meta?.status === 'ready' && (
            <div className="text-sm text-bl-muted space-y-1">
              <p>
                {meta.fileCount} source files · indexed{' '}
                {meta.indexedAt ? new Date(meta.indexedAt).toLocaleString() : ''}
              </p>
              {meta.graphEdgeCount != null && (
                <p className="flex items-center gap-1.5 text-bl-success">
                  <Network className="h-4 w-4" />
                  Structure graph: {meta.graphNodeCount ?? 0} nodes · {meta.graphEdgeCount}{' '}
                  import edges
                  {meta.graphBuiltAt
                    ? ` · analyzed ${new Date(meta.graphBuiltAt).toLocaleString()}`
                    : ''}
                </p>
              )}
            </div>
          )}

          {scanning && (
            <div className="flex items-center gap-2 text-sm text-bl-accent">
              <LoadingSpinner />
              Scanning & analyzing… {repoScanCount} files
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button onClick={handleSelectFolder} disabled={scanning || !projectId}>
              <FolderOpen className="h-4 w-4" />
              Select folder
            </Button>
            <Button
              variant="secondary"
              onClick={handleRescan}
              disabled={scanning || !projectId || !meta}
            >
              <RefreshCw className="h-4 w-4" />
              Rescan & analyze
            </Button>
            <Button
              variant="danger"
              onClick={handleDisconnect}
              disabled={scanning || !meta}
            >
              <Trash2 className="h-4 w-4" />
              Clear index
            </Button>
          </div>

          <p className="text-xs text-bl-muted">
            After scan, the app traces imports, maps components/hooks/services, and infers
            state/event flow. Rescan after major refactors.
          </p>
        </Card>

        <Card className="space-y-4">
          <CardHeader>
            <CardTitle>Structure & flow traces</CardTitle>
          </CardHeader>
          <p className="text-xs text-bl-muted">
            Pick a trace type, enter a topic (feature name, component, hook), then preview what
            the AI will see.
          </p>
          <RepoTraceTools
            value={traceMode}
            onChange={setTraceMode}
            disabled={!meta || meta.fileCount === 0}
          />
          <div className="flex gap-2">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g. Destinee dashboard auth useAuth"
            />
            <Button
              variant="secondary"
              onClick={handleTracePreview}
              disabled={!meta || !searchQuery.trim() || tracing}
            >
              {tracing ? <LoadingSpinner /> : 'Preview'}
            </Button>
          </div>
          {tracePreview && (
            <pre className="text-xs rounded-lg bg-bl-surface-2 border border-bl-border p-3 max-h-80 overflow-y-auto whitespace-pre-wrap font-mono text-bl-muted">
              {tracePreview}
            </pre>
          )}
        </Card>

        <Card className="space-y-3">
          <CardHeader>
            <CardTitle>Quick file search</CardTitle>
          </CardHeader>
          <div className="flex gap-2">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Keyword search only"
              onKeyDown={(e) => e.key === 'Enter' && handleTestSearch()}
            />
            <Button
              variant="secondary"
              onClick={handleTestSearch}
              disabled={!meta || meta.fileCount === 0 || searching}
            >
              {searching ? <LoadingSpinner /> : <Search className="h-4 w-4" />}
            </Button>
          </div>
          {searchResults.length > 0 && (
            <ul className="space-y-2 max-h-48 overflow-y-auto">
              {searchResults.map((hit) => (
                <li
                  key={hit.path}
                  className="rounded-lg border border-bl-border bg-bl-surface-2 p-2 text-xs font-mono"
                >
                  {hit.path} <span className="text-bl-muted">({hit.score})</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="bg-bl-surface-2/50 border-dashed">
          <p className="text-sm text-bl-muted">
            <strong className="text-bl-text">Semantic search:</strong> runs after Scan when{' '}
            <code className="text-xs">nomic-embed-text</code> is installed (
            <code className="text-xs">ollama pull nomic-embed-text</code>). Agent tool:{' '}
            <code className="text-xs">codebase_search</code>.
          </p>
          <p className="text-sm text-bl-muted mt-2">
            In <Link to="/" className="text-bl-accent hover:underline">Assistant</Link>, use{' '}
            <strong>Ask about Repo</strong> and the trace chips for relationship-aware answers.
          </p>
        </Card>
      </div>
    </div>
  )
}
