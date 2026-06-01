import type { ElectronAPI } from '@/types/electron'
import { isElectronDesktop } from '@/lib/platform'

export function getElectronAPI(): ElectronAPI | null {
  if (!isElectronDesktop()) return null
  return window.electronAPI ?? null
}

export function requireElectronAPI(): ElectronAPI {
  const api = getElectronAPI()
  if (!api) throw new Error('Desktop API only available in Electron')
  return api
}
