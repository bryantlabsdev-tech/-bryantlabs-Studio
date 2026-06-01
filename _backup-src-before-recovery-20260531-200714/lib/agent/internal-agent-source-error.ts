export const INTERNAL_AGENT_SOURCE_ERROR_KIND = 'internal_agent_source_error' as const

export interface ParsedInternalAgentSourceError {
  kind: typeof INTERNAL_AGENT_SOURCE_ERROR_KIND
  message: string
  missingExport?: string
  modulePath?: string
  importingFile?: string
}

const INTERNAL_ERROR_MARKERS = [
  /does not provide an export named/i,
  /is not exported from/i,
  /has no exported member/i,
  /cannot find module/i,
  /cannot access .+ before initialization/i,
  /export named/i,
  /module not found/i,
  /has been externalized for browser compatibility/i,
  /circular dependency/i,
  /failed to fetch dynamically imported module/i,
  /unexpected token.*export/i,
] as const

/** Vite / TS / runtime messages for BLAI's own source modules. */
export function isInternalAgentSourceErrorMessage(message: string): boolean {
  const m = message.trim()
  if (!m) return false
  if (!/\b(?:src\/lib\/agent|@\/lib\/agent)\b/i.test(m) && !/\/lib\/agent\//i.test(m)) {
    if (!INTERNAL_ERROR_MARKERS.some((re) => re.test(m))) return false
    return /\bagent\b/i.test(m) && /export|module/i.test(m)
  }
  return INTERNAL_ERROR_MARKERS.some((re) => re.test(m))
}

export function isInternalAgentSourceError(error: unknown): boolean {
  if (error instanceof Error) {
    return isInternalAgentSourceErrorMessage(error.message)
  }
  if (typeof error === 'string') {
    return isInternalAgentSourceErrorMessage(error)
  }
  return false
}

function normalizeModulePath(raw: string): string {
  let p = raw.trim().replace(/\\/g, '/')
  if (p.startsWith('@/')) p = `src/${p.slice(2)}`
  if (p.startsWith('/src/')) p = p.slice(1)
  if (!p.startsWith('src/')) {
    const idx = p.indexOf('src/lib/agent/')
    if (idx >= 0) p = p.slice(idx)
  }
  if (!p.endsWith('.ts') && !p.endsWith('.tsx')) {
    if (!p.endsWith('/')) p += '.ts'
  }
  return p
}

export function parseInternalAgentSourceError(error: unknown): ParsedInternalAgentSourceError | null {
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  if (!isInternalAgentSourceErrorMessage(message)) return null

  const missingExport =
    message.match(/export named ['"]([^'"]+)['"]/i)?.[1] ??
    message.match(/exported member ['"]([^'"]+)['"]/i)?.[1] ??
    message.match(/import\s*\{\s*([^}]+)\s*\}/i)?.[1]?.split(',')[0]?.trim()

  const modulePath =
    message.match(/['"](@\/lib\/agent\/[^'"]+)['"]/i)?.[1] ??
    message.match(/['"](\/?src\/lib\/agent\/[^'"]+\.tsx?)['"]/i)?.[1] ??
    message.match(/from ['"]([^'"]*lib\/agent\/[^'"]+)['"]/i)?.[1]

  const importingFile =
    message.match(/at\s+(\S*src\/lib\/agent\/\S+\.tsx?)/i)?.[1] ??
    message.match(/(\S*src\/lib\/agent\/\S+\.tsx?):\d+/i)?.[1]

  return {
    kind: INTERNAL_AGENT_SOURCE_ERROR_KIND,
    message,
    missingExport: missingExport?.replace(/\s+as\s+\w+$/, '').trim(),
    modulePath: modulePath ? normalizeModulePath(modulePath) : undefined,
    importingFile: importingFile ? normalizeModulePath(importingFile) : undefined,
  }
}

export function internalAgentSourceErrorSignature(parsed: ParsedInternalAgentSourceError): string {
  return `${parsed.missingExport ?? 'unknown'}:${parsed.modulePath ?? 'unknown'}`
}

export function formatInternalAgentSourceErrorLog(
  parsed: ParsedInternalAgentSourceError,
  extra?: Record<string, string | boolean | undefined>
): string {
  const parts = [
    'internal_agent_source_error=true',
    parsed.missingExport ? `missingExport=${parsed.missingExport}` : undefined,
    parsed.modulePath ? `modulePath=${parsed.modulePath}` : undefined,
    parsed.importingFile ? `importingFile=${parsed.importingFile}` : undefined,
  ]
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined) parts.push(`${k}=${v}`)
    }
  }
  return parts.filter(Boolean).join(' ')
}

export function formatInternalAgentSourceFailureMessage(
  parsed: ParsedInternalAgentSourceError,
  repairSummary: string
): string {
  return [
    'BLAI internal source error (agent code, not your app).',
    formatInternalAgentSourceErrorLog(parsed),
    repairSummary,
    'Restart npm run electron:dev after the patch is applied so Vite reloads modules.',
  ].join('\n')
}
