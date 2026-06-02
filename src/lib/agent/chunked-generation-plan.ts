/**
 * Phase C — SaaS-scale chunked generation planning.
 *
 * Large products (CRM, dashboards, admin panels, multi-route SaaS) exceed the
 * one-shot bundle ceiling. Rather than generating ~20–30 files in a single pass
 * (which truncates / fails assembly at scale), this splits a planned file set
 * into dependency-ordered chunks that can be generated feature-by-feature,
 * route-by-route, and screen-by-screen, then assembled.
 *
 * Pure + dependency-free for unit-testing.
 */

export type ChunkKind = 'foundation' | 'shared' | 'feature' | 'route' | 'screen'

export interface GenerationFileSpec {
  path: string
  /** Optional role hint from the blueprint (component/lib/types/...). */
  role?: string
}

export interface GenerationChunk {
  id: string
  kind: ChunkKind
  label: string
  files: string[]
  /** Chunk ids this chunk depends on (must be generated first). */
  dependsOn: string[]
}

export interface ChunkedGenerationPlan {
  chunks: GenerationChunk[]
  totalFiles: number
  /** True when the project is beyond the single-pass ceiling. */
  chunked: boolean
  /** True when the project exceeds even the SaaS ceiling (needs trimming). */
  oversized: boolean
}

/** Single-pass bundle works well up to here. */
export const SINGLE_PASS_FILE_CEILING = 24
/** Maximum files a chunked SaaS-scale generation will attempt. */
export const SAAS_SCALE_MAX_FILES = 150
/** Default files per generation chunk. */
export const DEFAULT_MAX_FILES_PER_CHUNK = 8

export function recommendsChunkedGeneration(fileCount: number): boolean {
  return fileCount > SINGLE_PASS_FILE_CEILING
}

function isFoundationPath(path: string): boolean {
  const p = path.toLowerCase()
  return (
    /(^|\/)src\/(main|app)\.(t|j)sx?$/.test(p) ||
    /(^|\/)src\/index\.(t|j)sx?$/.test(p) ||
    /(^|\/)(src\/)?(index|app|main|global|styles?)\.(css|scss|sass|less)$/.test(p) ||
    /(^|\/)src\/(types?|models?)\//.test(p) ||
    /(^|\/)src\/(types?|models?)\.(t|j)s$/.test(p) ||
    p.endsWith('package.json') ||
    /tsconfig|vite\.config|index\.html/.test(p)
  )
}

function isSharedPath(path: string): boolean {
  const p = path.toLowerCase()
  return (
    /(^|\/)src\/(lib|utils?|hooks?|contexts?|services?|api|store|state)\//.test(p) ||
    /(^|\/)src\/(lib|utils?|services?|store)\.(t|j)s$/.test(p)
  )
}

interface Bucket {
  kind: ChunkKind
  group: string
  files: string[]
}

/** Identify a feature/route/screen group key for a path. */
function groupKey(path: string): { kind: ChunkKind; group: string } | null {
  const p = path.toLowerCase()
  const featureMatch = p.match(/(?:^|\/)src\/features?\/([^/]+)\//)
  if (featureMatch) return { kind: 'feature', group: featureMatch[1] }
  const routeMatch = p.match(/(?:^|\/)src\/(?:routes?|pages?)\/([^/]+)/)
  if (routeMatch) return { kind: 'route', group: routeMatch[1].replace(/\.(t|j)sx?$/, '') }
  const screenMatch = p.match(/(?:^|\/)src\/(?:screens?|views?)\/([^/]+)/)
  if (screenMatch) return { kind: 'screen', group: screenMatch[1].replace(/\.(t|j)sx?$/, '') }
  const compMatch = p.match(/(?:^|\/)src\/components?\/([^/]+)\//)
  if (compMatch) return { kind: 'feature', group: compMatch[1] }
  return null
}

function chunkLabel(kind: ChunkKind, group: string): string {
  switch (kind) {
    case 'foundation':
      return 'Foundation (entry, styles, types)'
    case 'shared':
      return 'Shared (lib, hooks, services, contexts)'
    case 'feature':
      return `Feature: ${group}`
    case 'route':
      return `Route: ${group}`
    case 'screen':
      return `Screen: ${group}`
  }
}

/**
 * Plan chunked generation for a planned file set. Returns a topologically
 * ordered chunk list (foundation → shared → features/routes/screens). Feature
 * chunks depend on foundation + shared. Large groups are split into sub-chunks.
 */
export function planChunkedGeneration(opts: {
  files: GenerationFileSpec[]
  maxFilesPerChunk?: number
}): ChunkedGenerationPlan {
  const maxPerChunk = Math.max(2, opts.maxFilesPerChunk ?? DEFAULT_MAX_FILES_PER_CHUNK)
  const paths = [...new Set(opts.files.map((f) => f.path))]
  const totalFiles = paths.length
  const oversized = totalFiles > SAAS_SCALE_MAX_FILES

  const foundation: string[] = []
  const shared: string[] = []
  const buckets = new Map<string, Bucket>()
  const leftover: string[] = []

  for (const path of paths) {
    if (isFoundationPath(path)) {
      foundation.push(path)
      continue
    }
    if (isSharedPath(path)) {
      shared.push(path)
      continue
    }
    const key = groupKey(path)
    if (key) {
      const id = `${key.kind}:${key.group}`
      let bucket = buckets.get(id)
      if (!bucket) {
        bucket = { kind: key.kind, group: key.group, files: [] }
        buckets.set(id, bucket)
      }
      bucket.files.push(path)
    } else {
      leftover.push(path)
    }
  }

  const chunks: GenerationChunk[] = []

  if (foundation.length) {
    // Foundation may also exceed the per-chunk cap on huge projects.
    splitIntoChunks(foundation, maxPerChunk).forEach((files, i) => {
      chunks.push({
        id: i === 0 ? 'foundation' : `foundation-${i + 1}`,
        kind: 'foundation',
        label: chunkLabel('foundation', ''),
        files,
        dependsOn: i === 0 ? [] : ['foundation'],
      })
    })
  }

  const foundationDep = chunks.length ? ['foundation'] : []

  if (shared.length) {
    splitIntoChunks(shared, maxPerChunk).forEach((files, i) => {
      chunks.push({
        id: i === 0 ? 'shared' : `shared-${i + 1}`,
        kind: 'shared',
        label: chunkLabel('shared', ''),
        files,
        dependsOn: i === 0 ? foundationDep : ['shared'],
      })
    })
  }

  const baseDeps = [
    ...foundationDep,
    ...(shared.length ? ['shared'] : []),
  ]

  // Stable ordering of feature/route/screen groups.
  const sortedBucketIds = [...buckets.keys()].sort()
  for (const id of sortedBucketIds) {
    const bucket = buckets.get(id)!
    const parts = splitIntoChunks(bucket.files, maxPerChunk)
    parts.forEach((files, i) => {
      chunks.push({
        id: parts.length > 1 ? `${id}#${i + 1}` : id,
        kind: bucket.kind,
        label:
          parts.length > 1
            ? `${chunkLabel(bucket.kind, bucket.group)} (part ${i + 1}/${parts.length})`
            : chunkLabel(bucket.kind, bucket.group),
        files,
        dependsOn: baseDeps,
      })
    })
  }

  if (leftover.length) {
    splitIntoChunks(leftover, maxPerChunk).forEach((files, i) => {
      chunks.push({
        id: `feature:misc${i > 0 ? `-${i + 1}` : ''}`,
        kind: 'feature',
        label: `Feature: misc${i > 0 ? ` (part ${i + 1})` : ''}`,
        files,
        dependsOn: baseDeps,
      })
    })
  }

  return {
    chunks,
    totalFiles,
    chunked: recommendsChunkedGeneration(totalFiles),
    oversized,
  }
}

function splitIntoChunks<T>(items: T[], size: number): T[][] {
  if (items.length <= size) return [items]
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

export function formatChunkPlanLog(plan: ChunkedGenerationPlan): string {
  return (
    `chunkedGeneration files=${plan.totalFiles} chunks=${plan.chunks.length} ` +
    `chunked=${plan.chunked} oversized=${plan.oversized} | ` +
    plan.chunks.map((c) => `${c.id}(${c.files.length})`).join(' ')
  )
}
