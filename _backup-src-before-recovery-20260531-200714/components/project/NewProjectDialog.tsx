import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FolderOpen,
  Loader2,
  Plus,
  X,
  AlertTriangle,
  FileCode2,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { cn } from '@/lib/utils'
import { isElectronDesktop } from '@/lib/platform'
import {
  buildNewProjectPlan,
  checkProjectPath,
  createProjectFromPlan,
  selectParentFolder,
} from '@/lib/project-creator/service'
import { PROJECT_TEMPLATES } from '@/lib/project-creator/templates'
import {
  NEW_PROJECT_UI_TEMPLATE_IDS,
  type ProjectTemplateId,
} from '@/lib/project-creator/types'
import { useAppStore } from '@/store/useAppStore'

type Step = 'configure' | 'preview' | 'creating' | 'done'

interface NewProjectDialogProps {
  open: boolean
  onClose: () => void
  /** Pre-fill name from agent task, e.g. "calculator app" */
  initialName?: string
}

export function NewProjectDialog({ open, onClose, initialName = '' }: NewProjectDialogProps) {
  const navigate = useNavigate()
  const repoScanCount = useAppStore((s) => s.repoScanCount)

  const [step, setStep] = useState<Step>('configure')
  const [name, setName] = useState(initialName)
  const [parentFolder, setParentFolder] = useState('')
  const [template, setTemplate] = useState<ProjectTemplateId>('react-vite')
  const [pathInfo, setPathInfo] = useState({ exists: false, isEmptyDir: false })
  const [runInstall, setRunInstall] = useState(true)
  const [startDev, setStartDev] = useState(false)
  const [overwrite, setOverwrite] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [resultPath, setResultPath] = useState<string | null>(null)

  const desktop = isElectronDesktop()

  const uiTemplates = useMemo(
    () => PROJECT_TEMPLATES.filter((t) => NEW_PROJECT_UI_TEMPLATE_IDS.includes(t.id)),
    []
  )

  const plan = useMemo(() => {
    if (!parentFolder.trim() || !name.trim()) return null
    return buildNewProjectPlan(
      { name, parentFolder, template },
      pathInfo
    )
  }, [name, parentFolder, template, pathInfo])

  useEffect(() => {
    if (!open) return
    setStep('configure')
    setName(initialName)
    setParentFolder('')
    setTemplate('react-vite')
    setPathInfo({ exists: false, isEmptyDir: false })
    setRunInstall(true)
    setStartDev(false)
    setOverwrite(false)
    setError(null)
    setStatus('')
    setResultPath(null)
  }, [open, initialName])

  useEffect(() => {
    if (!parentFolder.trim() || !name.trim() || !desktop) return
    let cancelled = false
    void checkProjectPath(parentFolder, name).then((info) => {
      if (!cancelled) setPathInfo(info)
    })
    return () => {
      cancelled = true
    }
  }, [parentFolder, name, desktop])

  const pickParent = useCallback(async () => {
    setError(null)
    const path = await selectParentFolder()
    if (path) setParentFolder(path)
  }, [])

  async function goPreview() {
    if (!plan) {
      setError('Enter a project name and select a parent folder.')
      return
    }
    if (plan.exists && !plan.isEmptyDir && !overwrite) {
      setError('Folder already exists. Enable overwrite or choose a different name.')
      return
    }
    setError(null)
    setStep('preview')
  }

  async function handleCreate() {
    if (!plan) return
    if (plan.exists && !plan.isEmptyDir && !overwrite) {
      setError('Folder is not empty. Enable overwrite or pick another name.')
      return
    }
    if (plan.exists && !plan.isEmptyDir && overwrite) {
      const ok = window.confirm(
        `Overwrite files in:\n${plan.absolutePath}\n\nThis cannot be undone.`
      )
      if (!ok) return
    }
    let doInstall = runInstall && plan.template !== 'blank'
    if (doInstall) {
      const ok = window.confirm(
        'Run npm install in the new project? (requires network access)'
      )
      if (!ok) doInstall = false
    }
    let doStartDev = startDev && Boolean(plan.devCommand)
    if (doStartDev) {
      const ok = window.confirm(
        `Start dev server after create?\n\n${plan.devCommand}\n\nOutput appears in dev logs and terminal.`
      )
      if (!ok) doStartDev = false
    }
    setStep('creating')
    setError(null)
    setStatus('Creating project files…')
    try {
      const res = await createProjectFromPlan(plan, {
        overwrite: overwrite || plan.isEmptyDir,
        runNpmInstall: doInstall,
        startDevServer: doStartDev,
      })
      setResultPath(res.absolutePath)
      setStatus(`Indexed ${res.fileCount} files.`)
      setStep('done')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create project')
      setStep('preview')
    }
  }

  function openAgent() {
    onClose()
    navigate('/agent')
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl border border-bl-border bg-bl-surface shadow-2xl overflow-hidden"
      >
        <header className="shrink-0 flex items-center gap-2 px-4 py-3 border-b border-bl-border">
          <Plus className="h-5 w-5 text-bl-accent" />
          <h2 className="text-base font-semibold text-bl-text flex-1">New project</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-bl-muted hover:text-bl-text hover:bg-bl-surface-2"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!desktop && (
            <p className="text-sm text-bl-warning bg-bl-warning/10 border border-bl-warning/30 rounded-lg px-3 py-2">
              Creating projects on disk requires the BryantLabs Agent desktop app (Electron).
            </p>
          )}

          {step === 'configure' && (
            <>
              <Input
                label="Project name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Calculator App"
              />
              <div>
                <label className="text-xs font-medium text-bl-muted block mb-1">
                  Parent folder
                </label>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={parentFolder}
                    placeholder="Select where to create the project folder…"
                    className="flex-1 min-w-0 rounded-lg border border-bl-border bg-bl-bg px-3 py-2 text-sm font-mono text-bl-text"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!desktop}
                    onClick={() => void pickParent()}
                  >
                    <FolderOpen className="h-4 w-4" />
                    Browse
                  </Button>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-bl-muted mb-2">Template</p>
                <div className="grid gap-2">
                  {uiTemplates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!desktop}
                      onClick={() => setTemplate(t.id)}
                      className={cn(
                        'text-left rounded-xl border px-3 py-2.5 transition-colors',
                        template === t.id
                          ? 'border-bl-accent bg-bl-accent/10'
                          : 'border-bl-border hover:border-bl-accent/40'
                      )}
                    >
                      <p className="text-sm font-medium text-bl-text">{t.label}</p>
                      <p className="text-[11px] text-bl-muted mt-0.5">{t.description}</p>
                    </button>
                  ))}
                </div>
              </div>

              {plan && plan.exists && (
                <div className="flex items-start gap-2 text-sm text-bl-warning bg-bl-warning/10 border border-bl-warning/30 rounded-lg px-3 py-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p>
                      <code className="text-xs">{plan.absolutePath}</code> already exists
                      {plan.isEmptyDir ? ' (empty)' : ' with files'}.
                    </p>
                    {!plan.isEmptyDir && (
                      <label className="flex items-center gap-2 mt-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={overwrite}
                          onChange={(e) => setOverwrite(e.target.checked)}
                        />
                        Overwrite existing files (requires confirmation on next step)
                      </label>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {step === 'preview' && plan && (
            <>
              <p className="text-sm text-bl-muted">
                Will create <strong className="text-bl-text">{plan.folderName}</strong> at:
              </p>
              <p className="text-xs font-mono text-bl-accent break-all bg-bl-bg rounded-lg px-3 py-2 border border-bl-border">
                {plan.absolutePath}
              </p>
              <p className="text-xs text-bl-muted">
                Template: {plan.templateLabel} · {plan.files.length} files
              </p>
              <ul className="max-h-40 overflow-y-auto rounded-lg border border-bl-border/60 bg-bl-bg/80 text-[11px] font-mono divide-y divide-bl-border/40">
                {plan.files.map((f) => (
                  <li key={f.path} className="px-2 py-1 text-bl-muted flex items-center gap-1.5">
                    <FileCode2 className="h-3 w-3 shrink-0" />
                    {f.path}
                  </li>
                ))}
              </ul>
              {plan.template !== 'blank' && (
                <label className="flex items-center gap-2 text-sm text-bl-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={runInstall}
                    onChange={(e) => setRunInstall(e.target.checked)}
                  />
                  Run <code className="text-xs">npm install</code> after creating files (recommended)
                </label>
              )}
              {plan.devCommand ? (
                <label className="flex items-center gap-2 text-sm text-bl-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={startDev}
                    onChange={(e) => setStartDev(e.target.checked)}
                  />
                  Start dev server when finished ({plan.devCommand})
                </label>
              ) : null}
            </>
          )}

          {step === 'creating' && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-bl-accent" />
              <p className="text-sm text-bl-text">{status}</p>
              {repoScanCount != null && (
                <p className="text-xs text-bl-muted">Indexing… {repoScanCount} files</p>
              )}
            </div>
          )}

          {step === 'done' && (
            <div className="space-y-2 py-4 text-center">
              <p className="text-sm text-bl-success font-medium">Project ready</p>
              {resultPath && (
                <p className="text-xs font-mono text-bl-muted break-all">{resultPath}</p>
              )}
              <p className="text-xs text-bl-muted">{status}</p>
            </div>
          )}

          {error && (
            <p className="text-sm text-bl-danger bg-bl-danger/10 border border-bl-danger/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        <footer className="shrink-0 flex justify-between gap-2 px-4 py-3 border-t border-bl-border bg-bl-surface/80">
          {step === 'preview' ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setStep('configure')}>
              <ChevronLeft className="h-4 w-4" />
              Back
            </Button>
          ) : (
            <div />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            {step === 'configure' && (
              <Button
                type="button"
                size="sm"
                disabled={!desktop || !plan}
                onClick={() => void goPreview()}
              >
                Preview files
                <ChevronRight className="h-4 w-4" />
              </Button>
            )}
            {step === 'preview' && (
              <Button type="button" size="sm" onClick={() => void handleCreate()}>
                Create project
              </Button>
            )}
            {step === 'done' && (
              <Button type="button" size="sm" onClick={openAgent}>
                Open in Agent
              </Button>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
