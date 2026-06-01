import type { AppSettings } from '@/types'

export function isAppEntryFile(path: string): boolean {
  const p = path.replace(/\\/g, '/').toLowerCase()
  return p.endsWith('app.tsx') || p.endsWith('app.jsx')
}

/** Built-in App.tsx templates are disabled — model output only. */
export function shouldUseAppCreationFallback(_opts: {
  path: string
  objective: string
  before: string
  settings?: AppSettings | null
}): boolean {
  return false
}

export function getAppCreationFallbackContent(_objective: string, _path = 'src/App.tsx'): string {
  return ''
}
