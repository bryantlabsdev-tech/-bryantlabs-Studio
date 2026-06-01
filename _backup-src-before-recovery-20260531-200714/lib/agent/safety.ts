import { isGeneratedOrBuildArtifact } from '@/lib/repo/source-quality'
import { IGNORED_DIR_NAMES } from '@/lib/repo/constants'

const BLOCKED_SEGMENTS = new Set([...IGNORED_DIR_NAMES, 'chunks', '_next'])

export function isPathEditable(path: string): boolean {
  const p = path.replace(/\\/g, '/').replace(/^\//, '')
  if (!p || p.includes('..')) return false
  if (isGeneratedOrBuildArtifact(p)) return false

  const parts = p.split('/')
  for (const part of parts) {
    if (BLOCKED_SEGMENTS.has(part)) return false
    if (part === 'package-lock.json' || part.endsWith('.lock')) return false
  }
  return true
}

export function filterEditablePaths(paths: string[]): string[] {
  return paths.filter(isPathEditable)
}

export function assertPatchSafe(path: string): void {
  if (!isPathEditable(path)) {
    throw new Error(`Cannot edit protected path: ${path}`)
  }
}
