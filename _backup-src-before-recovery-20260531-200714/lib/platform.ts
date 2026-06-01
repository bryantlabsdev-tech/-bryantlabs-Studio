import { LOCAL_FIRST_ENFORCED } from '@/config/local-first'

export function isElectronDesktop(): boolean {
  return typeof window !== 'undefined' && window.electronAPI?.isDesktop === true
}

export function getRuntimeLabel(): string {
  if (!isElectronDesktop()) {
    return LOCAL_FIRST_ENFORCED ? 'Browser (limited)' : 'Browser'
  }
  return 'Desktop (local)'
}

export function isLocalDesktopRuntime(): boolean {
  return isElectronDesktop()
}
