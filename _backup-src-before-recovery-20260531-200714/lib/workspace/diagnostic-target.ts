/**
 * Resolve the file that should be edited for a build/dev-server error.
 * Vite often reports: Failed to resolve import "…" from "src/main.tsx"
 */

const VITE_FROM_QUOTED =
  /\bfrom\s+["']([^"']+\.(?:tsx?|jsx?|mjs|cjs|vue|svelte))["']/i
const VITE_FILE_LINE =
  /(?:^|\s)((?:src|app|lib|components|pages|electron)[/\\][\w./\-[\]()]+?\.(?:tsx?|jsx?|mjs|cjs)):(\d+)(?::(\d+))?/i
const PATH_IN_MSG =
  /(?:^|\s|["'])((?:src|app|lib|components|pages|electron)[/\\][\w./\-[\]()]+?\.(?:tsx?|jsx?|json|css|mjs|cjs))(?:["':)]|\s|$)/i
const QUOTED_SOURCE =
  /["']((src|app|lib|components|pages|electron)[/\\][\w./\-[\]()]+?\.(?:tsx?|jsx?|mjs|cjs))["']/gi

export interface ParsedDiagnosticLocation {
  filePath?: string
  line?: number
  column?: number
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '')
}

/** Prefer the module that owns the error (after "from"), not the unresolved import path. */
export function extractDiagnosticFilePath(message: string): ParsedDiagnosticLocation {
  const text = message.trim()
  if (!text) return {}

  const fromMatch = text.match(VITE_FROM_QUOTED)
  if (fromMatch?.[1]) {
    const filePath = normalizePath(fromMatch[1])
    const lineMatch = text.match(/:(\d+):(\d+)/)
    return {
      filePath,
      line: lineMatch ? Number(lineMatch[1]) : undefined,
      column: lineMatch ? Number(lineMatch[2]) : undefined,
    }
  }

  const fileLine = text.match(VITE_FILE_LINE)
  if (fileLine?.[1]) {
    return {
      filePath: normalizePath(fileLine[1]),
      line: fileLine[2] ? Number(fileLine[2]) : undefined,
      column: fileLine[3] ? Number(fileLine[3]) : undefined,
    }
  }

  const pathMatch = text.match(PATH_IN_MSG)
  if (pathMatch?.[1]) {
    const lc = text.match(/:(\d+):(\d+)/)
    return {
      filePath: normalizePath(pathMatch[1]),
      line: lc ? Number(lc[1]) : undefined,
      column: lc ? Number(lc[2]) : undefined,
    }
  }

  const quoted: string[] = []
  let m: RegExpExecArray | null
  const re = new RegExp(QUOTED_SOURCE.source, 'gi')
  while ((m = re.exec(text)) !== null) {
    quoted.push(normalizePath(m[1]))
  }
  if (quoted.length === 1) {
    return { filePath: quoted[0] }
  }
  if (quoted.length > 1) {
    const fromIdx = text.toLowerCase().indexOf(' from ')
    if (fromIdx >= 0) {
      const after = text.slice(fromIdx)
      for (const p of quoted) {
        if (after.includes(p)) return { filePath: p }
      }
    }
    return { filePath: quoted[quoted.length - 1] }
  }

  return {}
}
