import type { TerminalDiagnostic } from '@/types/workspace'
import { parseDiagnosticsFromLogs } from '@/lib/workspace/diagnostics'

let lastProcessedCount = 0
let cachedByFile = new Map<string, TerminalDiagnostic[]>()
let mergedCache: TerminalDiagnostic[] = []

export function resetDiagnosticsCache() {
  lastProcessedCount = 0
  cachedByFile.clear()
  mergedCache = []
}

export function appendDiagnosticsFromLogs(
  lines: { ts: number; line: string }[],
  source: TerminalDiagnostic['source'] = 'dev-server'
): TerminalDiagnostic[] {
  if (lines.length < lastProcessedCount) {
    resetDiagnosticsCache()
  }

  const newLines = lines.slice(lastProcessedCount)
  lastProcessedCount = lines.length

  if (newLines.length === 0) return mergedCache

  const fresh = parseDiagnosticsFromLogs(newLines, source)
  for (const d of fresh) {
    if (d.filePath) {
      const key = d.filePath
      const list = cachedByFile.get(key) ?? []
      if (!list.some((x) => x.raw === d.raw)) {
        list.push(d)
        cachedByFile.set(key, list.slice(-6))
      }
    }
    if (!mergedCache.some((x) => x.id === d.id)) {
      mergedCache.push(d)
    }
  }

  mergedCache = mergedCache.slice(-32)
  return mergedCache
}

export function getLatestError(): TerminalDiagnostic | null {
  const errors = mergedCache.filter((d) => d.severity === 'error')
  return errors[errors.length - 1] ?? null
}

export function getDiagnosticsForFile(file: string): TerminalDiagnostic[] {
  return cachedByFile.get(file.replace(/\\/g, '/')) ?? []
}
