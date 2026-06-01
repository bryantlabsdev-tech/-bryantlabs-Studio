import { getElectronAPI } from '@/lib/electron/api'
import { getLastParentFolder, saveLastParentFolder } from '@/lib/project-creator/create-build-defaults'
import { selectParentFolder } from '@/lib/project-creator/service'

/** Resolve where new greenfield projects are created (no wizard). */
export async function resolveGreenfieldParentFolder(): Promise<string> {
  const last = getLastParentFolder().trim()
  if (last) return last

  const api = getElectronAPI()
  const defaults = await api?.getDefaultParentFolder?.()
  if (defaults?.ok && defaults.path) {
    saveLastParentFolder(defaults.path)
    return defaults.path
  }

  const picked = await selectParentFolder()
  if (picked) {
    saveLastParentFolder(picked)
    return picked
  }

  throw new Error('Choose a parent folder for new projects (Desktop → APPS is used when available).')
}
