import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  X,
  Loader2,
  FolderOpen,
  FileCode2,
  ChevronRight,
  ChevronLeft,
  Check,
  AlertTriangle,
  ExternalLink,
  RotateCcw,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { cn } from '@/lib/utils'
import { isElectronDesktop } from '@/lib/platform'
import {
  buildNewProjectPlan,
  checkProjectPath,
  selectParentFolder,
  sanitizeProjectFolderName,
  validateProjectFolderName,
  validateProjectAbsolutePath,
  MAX_PROJECT_FOLDER_NAME,
} from '@/lib/project-creator/service'
import { PROJECT_TEMPLATES } from '@/lib/project-creator/templates'
import type { ProjectTemplateId } from '@/lib/project-creator/types'
import { useCreateBuildStore } from '@/store/useCreateBuildStore'
import {
  getLastParentFolder,
  suggestedParentFolderHint,
} from '@/lib/project-creator/create-build-defaults'
import { runCreateBuildFlow } from '@/lib/project-creator/create-build-flow'
import type { CreateBuildTimelineStep } from '@/lib/project-creator/create-build-types'
import { getElectronAPI } from '@/lib/electron/api'
import { useDesktopStore } from '@/store/useDesktopStore'

type WizardStep = 'configure' | 'preview'

export function CreateBuildWizard() {
  const phase = useCreateBuildStore((s) => s.phase)
  const intent = useCreateBuildStore((s) => s.intent)
  const originalTask = useCreateBuildStore((s) => s.originalTask)
  const options = useCreateBuildStore((s) => s.options)
  const steps = useCreateBuildStore((s) => s.steps)
  const activeStepId = useCreateBuildStore((s) => s.activeStepId)
  const error = useCreateBuildStore((s) => s.error)
  const resultPath = useCreateBuildStore((s) => s.resultPath)
  const setOptions = useCreateBuildStore((s) => s.setOptions)
  const close = useCreateBuildStore((s) => s.close)
  const setRunning = useCreateBuildStore((s) => s.setRunning)
  const setProgress = useCreateBuildStore((s) => s.setProgress)
  const setDone = useCreateBuildStore((s) => s.setDone)
  const setError = useCreateBuildStore((s) => s.setError)

  const [wizardStep, setWizardStep] = useState<WizardStep>('configure')
  const [name, setName] = useState('')
  const [parentFolder, setParentFolder] = useState('')
  const [template, setTemplate] = useState<ProjectTemplateId>('react-vite')
  const [pathInfo, setPathInfo] = useState({ exists: false, isEmptyDir: false })
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const desktop = isElectronDesktop()
  const open = phase !== 'idle'

  useEffect(() => {
    if (!open || !intent) return
    setWizardStep('configure')
    setName(intent.projectName)
    setTemplate(intent.template)
    setParentFolder(getLastParentFolder())
    setPathInfo({ exists: false, isEmptyDir: false })
    setLocalError(null)
    setShowAdvanced(false)
  }, [open, intent])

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

  const plan = useMemo(() => {
    if (!intent || !parentFolder.trim() || !name.trim()) return null
    return buildNewProjectPlan({ name, parentFolder, template }, pathInfo)
  }, [intent, name, parentFolder, template, pathInfo])

  const pickParent = useCallback(async () => {
    setLocalError(null)
    const path = await selectParentFolder()
    if (path) setParentFolder(path)
  }, [])

  const folderValidation = useMemo(() => validateProjectFolderName(name), [name])
  const pathValidation = useMemo(
    () =>
      parentFolder.trim() && folderValidation.ok
        ? validateProjectAbsolutePath(parentFolder, folderValidation.name)
        : null,
    [parentFolder, folderValidation]
  )

  const canProceed =
    desktop &&
    !!plan &&
    folderValidation.ok &&
    (!pathValidation || pathValidation.ok)

  async function runBuild() {
    if (!plan || !intent) return
    const folderCheck = validateProjectFolderName(name)
    if (!folderCheck.ok) {
      setLocalError(folderCheck.error ?? 'Invalid project name')
      return
    }
    const pathCheck = validateProjectAbsolutePath(parentFolder, folderCheck.name)
    if (!pathCheck.ok) {
      setLocalError(pathCheck.error ?? 'Invalid project path')
      return
    }
    if (intent.folderNameTruncated && folderCheck.name === intent.projectName) {
      const ok = window.confirm(
        `Project folder name: "${folderCheck.name}"\n\nThis is a shortened name from your longer request. Continue?`
      )
      if (!ok) return
    }
    if (plan.exists && !plan.isEmptyDir && !options.overwrite) {
      setLocalError('Folder exists. Enable overwrite in Advanced or change the name.')
      return
    }
    if (plan.exists && !plan.isEmptyDir && options.overwrite) {
      const ok = window.confirm(`Overwrite files in:\n${plan.absolutePath}?`)
      if (!ok) return
    }

    setLocalError(null)
    setRunning()

    try {
      const result = await runCreateBuildFlow(
        plan,
        originalTask,
        {
          ...options,
          overwrite: options.overwrite || plan.isEmptyDir,
        },
        (timelineSteps, activeId, detail) => {
          setProgress(timelineSteps, activeId, detail)
        }
      )

      const agentTask = options.startAgentTask ? intent.firstBuildTask : null
      setDone(result.projectId, result.absolutePath, agentTask)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Create + Build failed')
    }
  }

  function openFolder() {
    if (!resultPath) return
    const pid = useCreateBuildStore.getState().projectId
    if (pid) void getElectronAPI()?.revealInFinder(pid, '.')
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl max-h-[92vh] flex flex-col rounded-2xl border border-bl-border bg-bl-surface shadow-2xl overflow-hidden"
      >
        <header className="shrink-0 flex items-center gap-2 px-4 py-3 border-b border-bl-border">
          <h2 className="text-base font-semibold text-bl-text flex-1">Create + Build</h2>
          {phase !== 'running' && (
            <button
              type="button"
              onClick={close}
              className="p-1 rounded-md text-bl-muted hover:text-bl-text hover:bg-bl-surface-2"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </header>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!desktop && (
            <p className="text-sm text-bl-warning bg-bl-warning/10 border border-bl-warning/30 rounded-lg px-3 py-2">
              Create + Build requires the BryantLabs Agent desktop app.
            </p>
          )}

          {(phase === 'wizard' && wizardStep === 'configure') && intent && (
            <>
              <p className="text-sm text-bl-muted">
                One flow: scaffold → install → dev server → preview → first AI build.
              </p>
              <div className="rounded-lg border border-bl-accent/30 bg-bl-accent/10 px-3 py-2 text-sm space-y-2">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-bl-muted">Project name</p>
                  <p className="text-bl-text font-mono font-medium">{intent.projectName}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-bl-muted">Original request</p>
                  <p className="text-xs text-bl-muted line-clamp-3">{originalTask}</p>
                </div>
              </div>
              {intent.folderNameTruncated && (
                <p className="text-xs text-bl-warning bg-bl-warning/10 border border-bl-warning/30 rounded-lg px-3 py-2">
                  Your request was long — we shortened the folder name to{' '}
                  <span className="font-mono">{intent.projectName}</span>. You can edit it below
                  (max {MAX_PROJECT_FOLDER_NAME} characters).
                </p>
              )}
              <Input
                label={`Folder name (max ${MAX_PROJECT_FOLDER_NAME} chars)`}
                value={name}
                onChange={(e) => setName(sanitizeProjectFolderName(e.target.value))}
              />
              {!folderValidation.ok && (
                <p className="text-xs text-bl-danger">{folderValidation.error}</p>
              )}
              {pathValidation && !pathValidation.ok && (
                <p className="text-xs text-bl-danger">{pathValidation.error}</p>
              )}
              <div>
                <label className="text-xs font-medium text-bl-muted block mb-1">
                  Parent folder
                </label>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={parentFolder}
                    placeholder={suggestedParentFolderHint()}
                    className="flex-1 min-w-0 rounded-lg border border-bl-border bg-bl-bg px-3 py-2 text-sm font-mono text-bl-text"
                  />
                  <Button type="button" variant="secondary" size="sm" onClick={() => void pickParent()}>
                    <FolderOpen className="h-4 w-4" />
                    Browse
                  </Button>
                </div>
              </div>
              <div>
                <p className="text-xs font-medium text-bl-muted mb-2">Template</p>
                <div className="grid gap-2">
                  {PROJECT_TEMPLATES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTemplate(t.id)}
                      className={cn(
                        'text-left rounded-xl border px-3 py-2 transition-colors',
                        template === t.id
                          ? 'border-bl-accent bg-bl-accent/10'
                          : 'border-bl-border hover:border-bl-accent/40'
                      )}
                    >
                      <p className="text-sm font-medium">{t.label}</p>
                      <p className="text-[11px] text-bl-muted">{t.description}</p>
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-bl-muted">
                First build task: <span className="text-bl-text">{intent.firstBuildTask}</span>
              </p>
              {plan?.exists && (
                <div className="flex items-start gap-2 text-sm text-bl-warning bg-bl-warning/10 border border-bl-warning/30 rounded-lg px-3 py-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <p>
                    <code className="text-xs">{plan.absolutePath}</code> exists
                    {plan.isEmptyDir ? ' (empty)' : ''}.
                  </p>
                </div>
              )}
              <button
                type="button"
                className="text-xs text-bl-accent hover:underline"
                onClick={() => setShowAdvanced((v) => !v)}
              >
                {showAdvanced ? 'Hide' : 'Show'} advanced options
              </button>
              {showAdvanced && (
                <div className="space-y-2 text-sm border border-bl-border rounded-lg p-3">
                  {(
                    [
                      ['runNpmInstall', 'Run npm install'],
                      ['startDevServer', 'Start dev server'],
                      ['openPreview', 'Open preview tab'],
                      ['startAgentTask', 'Start first AI build task'],
                      ['overwrite', 'Overwrite existing files'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={options[key]}
                        onChange={(e) => setOptions({ [key]: e.target.checked })}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              )}
              {localError && (
                <p className="text-sm text-bl-danger bg-bl-danger/10 border border-bl-danger/30 rounded-lg px-3 py-2">
                  {localError}
                </p>
              )}
            </>
          )}

          {phase === 'wizard' && wizardStep === 'preview' && plan && (
            <>
              <p className="text-sm text-bl-muted">
                {plan.files.length} files at <code className="text-xs">{plan.absolutePath}</code>
              </p>
              <ul className="max-h-40 overflow-y-auto rounded-lg border border-bl-border text-[11px] font-mono divide-y divide-bl-border/40">
                {plan.files.map((f) => (
                  <li key={f.path} className="px-2 py-1 text-bl-muted flex gap-1.5">
                    <FileCode2 className="h-3 w-3 shrink-0" />
                    {f.path}
                  </li>
                ))}
              </ul>
            </>
          )}

          {(phase === 'running' || phase === 'done' || phase === 'error') && (
            <Timeline steps={steps} activeId={activeStepId} />
          )}

          {phase === 'error' && error && (
            <p className="text-sm text-bl-danger bg-bl-danger/10 border border-bl-danger/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          {phase === 'done' && resultPath && (
            <p className="text-sm text-bl-success">
              Project ready at <code className="text-xs break-all">{resultPath}</code>
            </p>
          )}
        </div>

        <footer className="shrink-0 flex justify-between gap-2 px-4 py-3 border-t border-bl-border bg-bl-surface/80">
          {phase === 'wizard' && wizardStep === 'preview' ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setWizardStep('configure')}>
              <ChevronLeft className="h-4 w-4" />
              Back
            </Button>
          ) : (
            <div />
          )}
          <div className="flex gap-2 flex-wrap justify-end">
            {phase === 'error' && (
              <Button type="button" size="sm" variant="secondary" onClick={() => void runBuild()}>
                <RotateCcw className="h-4 w-4" />
                Retry
              </Button>
            )}
            {phase === 'done' && (
              <>
                <Button type="button" size="sm" variant="secondary" onClick={openFolder}>
                  <FolderOpen className="h-4 w-4" />
                  Open folder
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => useDesktopStore.getState().setCenterTab('preview')}
                >
                  <ExternalLink className="h-4 w-4" />
                  Preview
                </Button>
                <Button type="button" size="sm" onClick={close}>
                  Done
                </Button>
              </>
            )}
            {phase === 'wizard' && wizardStep === 'configure' && (
              <Button
                type="button"
                size="sm"
                disabled={!canProceed}
                onClick={() => {
                  if (plan?.exists && !plan.isEmptyDir && !options.overwrite) {
                    setLocalError('Enable overwrite or pick another name.')
                    return
                  }
                  setWizardStep('preview')
                }}
              >
                Preview files
                <ChevronRight className="h-4 w-4" />
              </Button>
            )}
            {phase === 'wizard' && wizardStep === 'preview' && (
              <Button type="button" size="sm" disabled={!canProceed} onClick={() => void runBuild()}>
                Create + Build
              </Button>
            )}
            {phase === 'running' && (
              <Button type="button" size="sm" variant="ghost" disabled>
                <Loader2 className="h-4 w-4 animate-spin" />
                Working…
              </Button>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}

function Timeline({
  steps,
  activeId,
}: {
  steps: CreateBuildTimelineStep[]
  activeId: string | null
}) {
  return (
    <ul className="space-y-2">
      {steps.map((s) => (
        <li
          key={s.id}
          className={cn(
            'flex items-start gap-2 text-sm rounded-lg px-2 py-1.5',
            s.id === activeId && s.status === 'active' && 'bg-bl-accent/10',
            s.status === 'warning' && 'bg-bl-warning/10',
            s.status === 'error' && 'bg-bl-danger/10'
          )}
        >
          <StepIcon status={s.status} />
          <div className="min-w-0 flex-1">
            <p
              className={cn(
                s.status === 'done' && 'text-bl-success',
                s.status === 'warning' && 'text-bl-warning',
                s.status === 'error' && 'text-bl-danger',
                s.status !== 'done' && s.status !== 'warning' && s.status !== 'error' && 'text-bl-text'
              )}
            >
              {s.label}
            </p>
            {s.detail && (
              <p
                className={cn(
                  'text-xs truncate',
                  s.status === 'done' && 'text-bl-success/90',
                  s.status === 'warning' && 'text-bl-warning/90',
                  s.status === 'error' && 'text-bl-danger/90',
                  s.status !== 'done' && s.status !== 'warning' && s.status !== 'error' && 'text-bl-muted'
                )}
              >
                {s.detail}
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

function StepIcon({ status }: { status: CreateBuildTimelineStep['status'] }) {
  if (status === 'active') return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-bl-accent" />
  if (status === 'done') return <Check className="h-4 w-4 shrink-0 text-bl-success" />
  if (status === 'warning') return <Check className="h-4 w-4 shrink-0 text-bl-warning" />
  if (status === 'error') return <AlertTriangle className="h-4 w-4 shrink-0 text-bl-danger" />
  return <span className="h-4 w-4 shrink-0 rounded-full border border-bl-border" />
}
