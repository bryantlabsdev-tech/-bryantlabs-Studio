import { LOCAL_FIRST_ENFORCED } from '@/config/local-first'
import { isCloudBoostEnabled } from '@/lib/ai/settings'
import { isElectronDesktop } from '@/lib/platform'
import { normalizeOllamaUrl } from '@/lib/ollama-url'
import { OLLAMA_OFFLINE_MESSAGE } from '@/lib/ollama'

export { normalizeOllamaUrl, resolveLocalOllamaUrl } from '@/lib/ollama-url'
import type { AppSettings } from '@/types'

export const LOCAL_FIRST_TAGLINE =
  'Local-first — Electron + filesystem + Ollama. Optional Gemini Cloud Boost for heavy coding tasks.'

export const DESKTOP_REQUIRED_MESSAGE =
  'BryantLabs Agent runs as a local desktop app. Launch with: npm run electron:dev'

export const ELECTRON_WRITE_REQUIRED_MESSAGE =
  'File changes require the desktop app (Electron filesystem). No remote server is used.'

export const OFFLINE_MODE_NPM_MESSAGE =
  'Offline mode is on — skipped npm install (needs internet). Run npm install in the terminal if needed.'

/** Registered agent tools — local implementations only. */
export const LOCAL_AGENT_TOOLS = [
  'read_file',
  'list_dir',
  'grep',
  'edit_file',
  'run_terminal',
  'read_diagnostics',
  'done',
] as const

export function requireElectronDesktop(feature = 'This feature'): void {
  if (!LOCAL_FIRST_ENFORCED) return
  if (!isElectronDesktop()) {
    throw new Error(`${feature} requires the BryantLabs Agent desktop app.\n\n${DESKTOP_REQUIRED_MESSAGE}`)
  }
}

export function canUseCloudBackend(settings: AppSettings): boolean {
  return isCloudBoostEnabled(settings)
}

/** True if hostname is loopback (Ollama / preview on this machine). */
export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]'
}

export function isLocalEndpointUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return isLoopbackHost(u.hostname)
  } catch {
    return false
  }
}

export function ollamaUrlWarning(url: string): string | null {
  const normalized = normalizeOllamaUrl(url)
  if (isLocalEndpointUrl(normalized)) return null
  return 'Using a non-localhost Ollama URL. BLAI does not use a cloud AI backend — this must be your own Ollama instance.'
}

export function isOfflineMode(settings: AppSettings): boolean {
  return settings.offlineMode === true
}

/** npm registry access — only when not in offline mode. */
export function isNetworkPackageCommand(command: string): boolean {
  const c = command.trim().toLowerCase()
  return (
    /^npm\s+install\b/.test(c) ||
    /^npm\s+i\b/.test(c) ||
    /^pnpm\s+install\b/.test(c) ||
    /^yarn\s+install\b/.test(c) ||
    /^yarn\b/.test(c) ||
    /^pnpm\b/.test(c)
  )
}

export function shouldSkipNetworkCommand(command: string, settings: AppSettings): boolean {
  return isOfflineMode(settings) && isNetworkPackageCommand(command)
}

export { OLLAMA_OFFLINE_MESSAGE }
