import { CommandPalette } from '@/components/ide/CommandPalette'
import { QuickOpen } from '@/components/ide/QuickOpen'
import { NewProjectDialog } from '@/components/project/NewProjectDialog'
import { CreateBuildWizard } from '@/components/project/CreateBuildWizard'
import { useNavigationShortcuts } from '@/hooks/useNavigationShortcuts'
import { useNewProjectDialogStore } from '@/store/useNewProjectDialogStore'

interface NavigationOverlaysProps {
  projectId: string | null
  onAskAboutFile?: (path: string) => void | Promise<void>
  onRescan?: () => void | Promise<void>
}

/** Global Cmd+K / Cmd+P overlays — browser + Electron */
export function NavigationOverlays({
  projectId,
  onAskAboutFile,
  onRescan,
}: NavigationOverlaysProps) {
  useNavigationShortcuts(true)
  const newProjectOpen = useNewProjectDialogStore((s) => s.open)
  const newProjectInitialName = useNewProjectDialogStore((s) => s.initialName)
  const closeNewProject = useNewProjectDialogStore((s) => s.closeDialog)

  return (
    <>
      <CommandPalette
        projectId={projectId}
        onAskAboutFile={onAskAboutFile}
        onRescan={onRescan}
      />
      <QuickOpen projectId={projectId} />
      <NewProjectDialog
        open={newProjectOpen}
        onClose={closeNewProject}
        initialName={newProjectInitialName}
      />
      <CreateBuildWizard />
    </>
  )
}
