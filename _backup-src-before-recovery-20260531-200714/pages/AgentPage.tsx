import { useState, useEffect, useRef, useCallback } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { useAgentStore, persistPatches } from '@/store/useAgentStore'
import { AgentFileTree } from '@/components/agent/AgentFileTree'
import { AgentDiffPanel } from '@/components/agent/AgentDiffPanel'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { PlanPathGroundingError } from '@/lib/agent/plan'
import type { PatchGenerationDebug } from '@/types/agent'
import { generateAgentPatches, PatchGenerationError } from '@/lib/agent/patch'
import { summarizePatchConfidence } from '@/lib/agent/confidence'
import { applyPatchesToRepo } from '@/lib/agent/apply'
import { useWorkspaceStore } from '@/store/useWorkspaceStore'
import { mergeSuggestedCommands } from '@/lib/agent/commands'
import { isElectronDesktop } from '@/lib/platform'
import { useElectronDesktop } from '@/hooks/useElectronDesktop'
import { useAppMenuBridge } from '@/hooks/useAppMenuBridge'
import { AgentIdeLayout } from '@/components/agent/desktop/AgentIdeLayout'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useNavigationCommandsStore } from '@/store/useNavigationCommandsStore'
import { invalidateRepoFileIndex } from '@/hooks/useRepoFileIndex'
import { NavigationOverlays } from '@/components/ide/NavigationOverlays'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { useRenderLoopGuard } from '@/hooks/useRenderLoopGuard'
import { ToastContainer } from '@/components/ide/ToastContainer'
import { useEditorStore } from '@/store/useEditorStore'
import { useToastStore } from '@/store/useToastStore'
import { selectAndIndexProject } from '@/lib/repo/service'
import { AgentShellProvider } from '@/context/AgentShellContext'
import { ComposerSurface } from '@/components/agent/composer/ComposerSurface'
import type { AgentPatch } from '@/types/agent'
import type { AgentProviderOverride } from '@/types/agent-run'
import { useComposerStore } from '@/store/useComposerStore'
import { runAgentGoal } from '@/lib/agent/run-agent'
import { LOCAL_FIRST_ENFORCED } from '@/config/local-first'
import { DESKTOP_REQUIRED_MESSAGE } from '@/lib/local-runtime'

export function AgentPage() {
  useRenderLoopGuard('AgentPage')
  const projects = useAppStore((s) => s.projects)
  const activeProjectId = useAppStore((s) => s.activeProjectId)
  const settings = useAppStore((s) => s.settings)
  const repoMeta = useAppStore((s) =>
    activeProjectId ? s.repoMetaByProject[activeProjectId] : undefined
  )

  const session = useAgentStore((s) => s.session)
  const selectedPatchId = useComposerStore((s) => s.selectedPatchId)
  const error = useAgentStore((s) => s.error)
  const statusMessage = useAgentStore((s) => s.statusMessage)
  const createSession = useAgentStore((s) => s.createSession)
  const updateSession = useAgentStore((s) => s.updateSession)
  const addMessage = useAgentStore((s) => s.addMessage)
  const setSelectedPatchId = useComposerStore((s) => s.setSelectedPatchId)
  const setCenterTab = useDesktopStore((s) => s.setCenterTab)

  const selectPatchForReview = useCallback(
    (id: string) => {
      setSelectedPatchId(id)
      setCenterTab('editor')
      useDesktopStore.getState().openRightPanel('diff')
    },
    [setSelectedPatchId, setCenterTab]
  )
  const setError = useAgentStore((s) => s.setError)
  const setStatus = useAgentStore((s) => s.setStatus)

  const [taskPrefill, setTaskPrefill] = useState<string | null>(null)
  const taskInputRef = useRef<HTMLTextAreaElement>(null)
  const [busy, setBusy] = useState(false)
  const [patchDebug, setPatchDebug] = useState<PatchGenerationDebug[]>([])
  const [patchErrorDetail, setPatchErrorDetail] = useState<string | null>(null)
  const project = projects.find((p) => p.id === activeProjectId) ?? projects[0]
  const projectId = project?.id

  const highlightPaths = [
    ...(session?.plan?.filesLikelyChanged.map((f) => f.path) ?? []),
    ...(session?.patches.map((p) => p.path) ?? []),
  ]

  const desktop = isElectronDesktop()
  useElectronDesktop(projectId)
  useAppMenuBridge(desktop)

  const pendingFixIdRef = useRef<string | null>(null)

  useEffect(() => {
    return useWorkspaceStore.subscribe((state, prevState) => {
      const fix = state.pendingDiagnosticFix
      const prevFix = prevState.pendingDiagnosticFix
      if (!fix?.instruction || fix === prevFix) return
      const fixKey = `${fix.filePath ?? ''}:${fix.line ?? ''}:${fix.instruction.slice(0, 40)}`
      if (pendingFixIdRef.current === fixKey) return
      pendingFixIdRef.current = fixKey
      void (async () => {
        const pid = useAppStore.getState().activeProjectId
        const { prepareErrorFix } = await import('@/lib/workspace/error-fix-flow')
        await prepareErrorFix(pid, fix)
        const consumed = useWorkspaceStore.getState().consumePendingDiagnosticFix()
        if (consumed?.instruction) {
          setTaskPrefill(consumed.instruction)
          useDesktopStore.getState().setAgentPanelOpen(true)
        }
      })()
    })
  }, [])
  const repoPath = useDesktopStore((s) => s.repoPath)
  const toast = useToastStore((s) => s.push)

  async function startTask(
    task: string,
    isErrorFix: boolean,
    providerOverride: AgentProviderOverride
  ) {
    setBusy(true)
    setError(null)
    setPatchDebug([])
    setPatchErrorDetail(null)
    try {
      if (!project?.id) throw new Error('Select a project first.')
      let sid = session?.id
      if (!sid) {
        sid = await createSession(project.id, task)
        await loadSession(sid)
      }
      await addMessage('user', task)

      if (!desktop && LOCAL_FIRST_ENFORCED) {
        throw new Error(DESKTOP_REQUIRED_MESSAGE)
      }

      setStatus('Agent running…')
      await runAgentGoal({
        project,
        settings,
        sessionId: sid,
        objective: task,
        isErrorFix,
        providerOverride,
      })
      await loadSession(sid)
      setStatus(null)
    } catch (e) {
      if (e instanceof PlanPathGroundingError) {
        const suggest =
          e.semanticSuggestions.length > 0
            ? `\n\nSuggested files:\n${e.semanticSuggestions.map((s) => `- ${s.path}${s.snippet ? ` — ${s.snippet}` : ''}`).join('\n')}`
            : ''
        setError(
          `${e.message}${suggest}\n\nSample indexed paths:\n${e.allowedSample.slice(0, 8).join('\n')}`
        )
      } else if (e instanceof PatchGenerationError) {
        setPatchErrorDetail(e.message)
        setError(e.message)
      } else if (e instanceof Error) {
        setError(e.message)
      }
      await updateSession({ phase: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function loadSession(id: string) {
    await useAgentStore.getState().loadSession(id)
  }

  async function handleGeneratePatch() {
    if (!session) return
    if (!session.planApproved) {
      setError('Approve the plan first.')
      return
    }
    setBusy(true)
    setError(null)
    setPatchErrorDetail(null)
    setPatchDebug([])
    try {
      await updateSession({ phase: 'generating_patches' })
      setStatus('Generating patches… (JSON mode, temp 0.1)')
      const proj = projects.find((p) => p.id === session.projectId)
      if (!proj || !session.plan) throw new Error('Missing project or plan')

      const result = await generateAgentPatches(settings, proj, session.task, session.plan)
      setPatchDebug(result.debug)

      const cmds = mergeSuggestedCommands(result.suggestedCommands, session.plan, result.patches)
      await persistPatches(session.id, result.patches, cmds)
      await loadSession(session.id)
      useComposerStore.getState().beginPatchReview(result.patches.map((p) => p.id))
      if (result.patches.length > 0) {
        useDesktopStore.getState().openRightPanel('diff')
      }
      const summary = summarizePatchConfidence(result.patches)
      const labelLine = summary.labels.join(', ')
      await addMessage(
        'assistant',
        `Generated **${result.patches.length}** patch(es). Avg confidence **${summary.averageScore}/100** (${labelLine}).` +
          (summary.uncertainFiles.length
            ? ` Uncertain: \`${summary.uncertainFiles.join('`, `')}\`.`
            : '') +
          ' Use the Composer review bar to accept or reject changes.'
      )
      setStatus('Patches ready for review.')
    } catch (e) {
      if (e instanceof PlanPathGroundingError) {
        setPatchErrorDetail(e.message)
        setError(
          `${e.message}\n\nUse only indexed paths, e.g.:\n${e.allowedSample.slice(0, 6).join('\n')}`
        )
      } else if (e instanceof PatchGenerationError) {
        setPatchDebug(e.debug.length ? e.debug : patchDebug)
        setPatchErrorDetail(e.message)
        setError(e.message)
      } else {
        setError(e instanceof Error ? e.message : 'Patch generation failed')
        setPatchErrorDetail(e instanceof Error ? e.message : null)
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleApplyOne(patchId: string) {
    const patch = session?.patches.find((p) => p.id === patchId)
    if (!patch) return
    const applied = useComposerStore.getState().appliedPatchIds
    if (applied.includes(patchId)) return
    await handleApplyPatches([patch], { skipConfirm: true })
  }

  async function handleApplyPatches(
    toApply: AgentPatch[],
    options?: { skipConfirm?: boolean }
  ) {
    if (!toApply.length || !projectId || !session) return
    const alreadyApplied = useComposerStore.getState().appliedPatchIds
    const pending = toApply.filter((p) => !alreadyApplied.includes(p.id))
    if (!pending.length) return
    toApply = pending
    const summary = summarizePatchConfidence(toApply)
    const lowConfidence = toApply.filter((p) => (p.confidence?.score ?? 100) < 50)
    const needsConfirm =
      !options?.skipConfirm &&
      (summary.uncertainFiles.length > 0 ||
        lowConfidence.length > 0 ||
        summary.minScore < 55)
    if (needsConfirm) {
      const ok = window.confirm(
        [
          `Average confidence: ${summary.averageScore}/100 (lowest ${summary.minScore}).`,
          summary.uncertainFiles.length
            ? `Uncertain files: ${summary.uncertainFiles.join(', ')}`
            : null,
          'Apply anyway?',
        ]
          .filter(Boolean)
          .join('\n\n')
      )
      if (!ok) return
    }

    setBusy(true)
    setError(null)
    try {
      await updateSession({ phase: 'applying' })
      const { batchId, changedPaths } = await applyPatchesToRepo(
        projectId,
        session.id,
        toApply,
        { objective: session.task }
      )
      useWorkspaceStore.getState().recordAction({
        type: 'patch-apply',
        status: 'accepted',
        summary: `Applied ${changedPaths.length} patch(es)`,
      })
      await updateSession({
        phase: 'applied',
        appliedAt: Date.now(),
        lastBackupBatchId: batchId,
      })
      await addMessage(
        'assistant',
        `Applied ${changedPaths.length} file(s):\n${changedPaths.map((p) => `- \`${p}\``).join('\n')}`
      )
      setStatus('Patches applied.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Apply failed')
    } finally {
      setBusy(false)
    }
  }

  async function clearSessionPatches() {
    if (!session) return
    await updateSession({ patches: [], phase: 'applied' })
    setSelectedPatchId(null)
  }

  function handleNewTask() {
    useAgentStore.getState().reset()
    useComposerStore.getState().reset()
    setTaskPrefill(null)
    setPatchDebug([])
    setPatchErrorDetail(null)
  }

  const focusAgentTask = useCallback((prefill?: string) => {
    if (prefill) setTaskPrefill(prefill)
    useDesktopStore.getState().setAgentPanelOpen(true)
    requestAnimationFrame(() => taskInputRef.current?.focus())
  }, [])

  const generatePatchRef = useRef(handleGeneratePatch)
  generatePatchRef.current = handleGeneratePatch

  useEffect(() => {
    if (!desktop) return
    useNavigationCommandsStore.getState().setHandlers({
      focusAgentTask,
      startGeneratePatch: () => {
        useDesktopStore.getState().setAgentPanelOpen(true)
        void generatePatchRef.current()
      },
      startNewAgentTask: handleNewTask,
    })
    return () => useNavigationCommandsStore.getState().clearHandlers()
  }, [desktop, focusAgentTask])

  const agentMainContent = (
    <ComposerSurface
      project={project}
      projectId={projectId}
      settings={settings}
      session={session}
      repoMetaFileCount={repoMeta?.fileCount}
      desktop={desktop}
      repoPath={repoPath}
      busy={busy}
      error={error}
      patchDebug={patchDebug}
      patchErrorDetail={patchErrorDetail}
      onNewTask={handleNewTask}
      onApplyPatches={handleApplyPatches}
      onApplyOne={handleApplyOne}
      onClearSessionPatches={clearSessionPatches}
      onAddMessage={addMessage}
      onCreateSession={createSession}
      onLoadSession={loadSession}
      onRunAgent={(task, isErrorFix, providerOverride) =>
        startTask(task, isErrorFix, providerOverride)
      }
      onOpenInEditor={async (path) => {
        if (!projectId) return
        await useEditorStore.getState().openFile(projectId, path)
        useDesktopStore.getState().setCenterTab('editor')
      }}
      setBusy={setBusy}
      setError={setError}
      setStatus={setStatus}
      setPatchDebug={setPatchDebug}
      setPatchErrorDetail={setPatchErrorDetail}
      taskPrefill={taskPrefill}
      onTaskPrefillConsumed={() => setTaskPrefill(null)}
    />
  )
  return (
    <ErrorBoundary label="Agent">
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden">
      {!repoMeta?.fileCount && (
        <div className="mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-bl-warning/30 bg-bl-warning/10 px-3 py-2 text-sm text-bl-warning ide-animate-in">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1 min-w-[200px]">
            Open <strong>Settings</strong> (activity bar), link your repo folder, then{' '}
            <strong>Rescan index</strong> so the agent can read and patch files.
          </span>
        </div>
      )}

      {error && (
        <div className="mx-3 mt-2 text-sm text-bl-danger bg-bl-danger/10 border border-bl-danger/30 rounded-xl px-3 py-2">
          {error}
        </div>
      )}
      {statusMessage && (
        <div className="mx-3 mt-2 text-xs text-bl-accent flex items-center gap-2">
          {busy && <LoadingSpinner />}
          {statusMessage}
        </div>
      )}
      <ToastContainer />

      <NavigationOverlays
        projectId={projectId ?? null}
        onAskAboutFile={
          projectId
            ? async (path) => {
                try {
                  await useEditorStore.getState().openFile(projectId, path)
                  focusAgentTask(`Explain and suggest improvements for ${path}`)
                } catch {
                  toast('Could not open file', 'error')
                }
              }
            : undefined
        }
        onRescan={
          projectId
            ? async () => {
                await selectAndIndexProject(projectId)
                invalidateRepoFileIndex(projectId)
                toast('Repository rescanned', 'success')
              }
            : undefined
        }
      />

      {desktop ? (
        <div className="flex flex-1 min-h-0 overflow-hidden">
        <AgentShellProvider
          value={{
            highlightPaths,
            onAskAboutFile: async (path) => {
              if (!projectId) return
              try {
                await useEditorStore.getState().openFile(projectId, path)
                useDesktopStore.getState().setCenterTab('editor')
                setTaskPrefill(`Explain and suggest improvements for ${path}`)
                useDesktopStore.getState().setAgentPanelOpen(true)
              } catch {
                toast('Could not open file', 'error')
              }
            },
          }}
        >
          <AgentIdeLayout
            projectId={projectId ?? null}
            highlightPaths={highlightPaths}
            onAskAboutFile={async (path) => {
              if (!projectId) return
              try {
                await useEditorStore.getState().openFile(projectId, path)
                useDesktopStore.getState().setCenterTab('editor')
                setTaskPrefill(`Explain and suggest improvements for ${path}`)
                useDesktopStore.getState().setAgentPanelOpen(true)
              } catch {
                toast('Could not open file', 'error')
              }
            }}
            onRescan={
              projectId
                ? async () => {
                    await selectAndIndexProject(projectId)
                    invalidateRepoFileIndex(projectId)
                    toast('Repository rescanned', 'success')
                  }
                : undefined
            }
            patches={session?.patches ?? []}
            selectedPatchId={selectedPatchId}
            onSelectPatch={selectPatchForReview}
            agentContent={agentMainContent}
          />
        </AgentShellProvider>
        </div>
      ) : (
      <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
        <aside className="lg:w-52 shrink-0 border-b lg:border-b-0 lg:border-r border-bl-border min-h-[120px] lg:min-h-0 max-h-40 lg:max-h-none">
          <AgentFileTree
            projectId={projectId ?? null}
            highlightPaths={highlightPaths}
          />
        </aside>

        <section className="flex flex-1 flex-col min-w-0 min-h-0">
          {agentMainContent}
        </section>

        <aside className="lg:w-[42%] shrink-0 border-t lg:border-t-0 lg:border-l border-bl-border min-h-[200px] lg:min-h-0 flex flex-col">
          <p className="text-[10px] uppercase tracking-wide text-bl-muted font-semibold px-3 py-2 border-b border-bl-border shrink-0">
            Diff preview
          </p>
          <div className="flex-1 min-h-0">
            <AgentDiffPanel
              patches={session?.patches ?? []}
              selectedId={selectedPatchId}
              onSelect={selectPatchForReview}
            />
          </div>
        </aside>
      </div>
      )}
    </div>
    </ErrorBoundary>
  )
}
