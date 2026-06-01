import type { SystemToolsSettings, SystemToolsSnapshot } from '@/types'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'

export const NPM_NOT_FOUND_MESSAGE =
  'Node/npm could not be found. Install Node.js or set npm path in Settings.'

export function isToolsNotFoundError(message?: string): boolean {
  if (!message) return false
  const m = message.toLowerCase()
  return (
    m.includes('tools_not_found') ||
    m.includes('command not found') ||
    m.includes('could not be found') ||
    m.includes('enoent')
  )
}

export function friendlyToolError(message?: string): string {
  if (!message) return NPM_NOT_FOUND_MESSAGE
  if (isToolsNotFoundError(message)) return NPM_NOT_FOUND_MESSAGE
  return message
}

export async function fetchSystemTools(force = false): Promise<SystemToolsSnapshot | null> {
  const api = getElectronAPI()
  if (!api?.getSystemTools) return null
  if (force && api.detectSystemTools) return api.detectSystemTools(true)
  return api.getSystemTools()
}

export async function applySystemToolOverrides(
  overrides: SystemToolsSettings
): Promise<SystemToolsSnapshot | null> {
  const api = getElectronAPI()
  if (!api?.setSystemToolOverrides) return null
  return api.setSystemToolOverrides({
    node: overrides.nodePath ?? '',
    npm: overrides.npmPath ?? '',
    npx: overrides.npxPath ?? '',
  })
}

export async function syncSystemToolsFromSettings(
  systemTools?: SystemToolsSettings
): Promise<void> {
  if (!isElectronDesktop()) return
  await applySystemToolOverrides(systemTools ?? {})
}
