import { useEffect } from 'react'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { useDesktopStore } from '@/store/useDesktopStore'

let bridgeStarted = false

/** Main-process terminal events → store; survives panel tab/collapse remounts. */
export function ensureTerminalBridge(): void {
  if (bridgeStarted || !isElectronDesktop()) return
  const api = getElectronAPI()
  if (!api) return
  bridgeStarted = true

  api.onTerminalOutput(({ id, data }) => {
    useDesktopStore.getState().appendTerminalOutput(id, data)
  })

  api.onTerminalExit(({ id }) => {
    useDesktopStore.getState().handleTerminalExit(id)
  })
}

/** Call once on Agent route — keeps PTY subscriptions alive in main only. */
export function useTerminalBridge(): void {
  useEffect(() => {
    ensureTerminalBridge()
  }, [])
}
