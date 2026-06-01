import { normalizeRepoPath } from '@/lib/repo/source-quality'

/** Case-insensitive path equality for repo-relative paths. */
export function pathsEqual(a: string, b: string): boolean {
  const na = normalizeRepoPath(a)
  const nb = normalizeRepoPath(b)
  if (!na || !nb) return false
  return na === nb || na.toLowerCase() === nb.toLowerCase()
}

export function syncRunCreatedFiles(
  target: Set<string>,
  paths?: Iterable<string>
): void {
  if (!paths) return
  for (const raw of paths) {
    const norm = normalizeRepoPath(raw)
    if (norm) target.add(norm)
  }
}

export function isPathInRunCreated(
  path: string,
  created?: Set<string>,
  createdPaths?: Iterable<string>
): boolean {
  const norm = normalizeRepoPath(path)
  if (!norm) return false

  if (created?.size) {
    for (const p of created) {
      if (pathsEqual(p, norm)) return true
    }
  }

  if (createdPaths) {
    for (const p of createdPaths) {
      if (pathsEqual(p, norm)) return true
    }
  }

  return false
}

/** True when the file has no real implementation yet (new or plan stub). */
export function isRunCreatedPlaceholderContent(content: string): boolean {
  const t = content.trim()
  if (!t) return true
  if (/return\s+null\s*;?/.test(t)) return true
  if (/Test Button/.test(t) && t.length < 280) return true
  if (
    /^export\s+default\s+function\s+\w+\s*\(\s*\)\s*\{[\s\S]*\}\s*$/m.test(t) &&
    t.length < 200
  ) {
    return true
  }
  return false
}

export function registerRunCreatedPath(
  path: string,
  opts: {
    runCreatedFiles?: Set<string>
    runCreatedFilePaths?: Iterable<string>
    beforeContent?: string
    /** Plan-scheduled create path — only mark when content is still a placeholder. */
    planScheduledCreate?: boolean
  }
): boolean {
  const norm = normalizeRepoPath(path)
  if (!norm || !opts.runCreatedFiles) return false

  let marked = false
  const before = opts.beforeContent ?? ''

  if (opts.runCreatedFilePaths && isPathInRunCreated(norm, undefined, opts.runCreatedFilePaths)) {
    opts.runCreatedFiles.add(norm)
    marked = true
  }

  if (!before.trim()) {
    opts.runCreatedFiles.add(norm)
    marked = true
  } else if (isRunCreatedPlaceholderContent(before)) {
    opts.runCreatedFiles.add(norm)
    marked = true
  } else if (opts.planScheduledCreate && isRunCreatedPlaceholderContent(before)) {
    opts.runCreatedFiles.add(norm)
    marked = true
  }

  return marked
}

function looksLikeCompleteTsx(content: string): boolean {
  const t = content.trim()
  return (
    /export\s+default\s+function\s+\w+/.test(t) ||
    /export\s+default\s+\w+/.test(t) ||
    (t.includes('return') && t.includes('(') && t.length > 40)
  )
}

/**
 * Build full file text for run-created files when the model sent find/replace only.
 */
export function synthesizeFullContentForRunCreated(
  before: string,
  replace: string,
  filePath: string
): string {
  const rep = replace.trim()
  if (!rep) return ''

  if (looksLikeCompleteTsx(rep)) return rep

  if (/^export\s+default\s/m.test(rep)) return rep

  const nameMatch = before.match(/export\s+default\s+function\s+(\w+)/)
  const baseName =
    nameMatch?.[1] ??
    filePath
      .split('/')
      .pop()
      ?.replace(/\.(tsx|jsx)$/i, '') ??
    'Component'

  if (rep.startsWith('type ') || rep.startsWith('interface ')) {
    if (/export\s+default/.test(rep)) return rep
    const fnMatch = rep.match(/export\s+default\s+function\s+\w+[\s\S]*/m)
    if (fnMatch) return rep
    return `${rep}\n\nexport default function ${baseName}() {\n  return null\n}\n`
  }

  if (/^\s*return\s+/.test(rep) || rep.startsWith('<')) {
    const body = rep.startsWith('return') ? rep : `return (\n    ${rep}\n  )`
    return `export default function ${baseName}() {\n  ${body}\n}\n`
  }

  if (rep.length >= 20) return rep

  return ''
}
