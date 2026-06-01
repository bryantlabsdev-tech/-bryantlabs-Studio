import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import type { ProjectFileMap } from '@/lib/agent/project-file-map'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

/** Child apps generated inside the BLAI monorepo workspace. */
export const GREENFIELD_CHILD_PROJECTS_DIR = 'projects'

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

export function isBlaiIdeWorkspace(repoPath: string | null): boolean {
  if (!repoPath) return false
  const norm = normalizePath(repoPath)
  return (
    norm.endsWith('/blai') ||
    norm.endsWith('/apps/blai') ||
    norm.includes('bryantlabs-agent') ||
    norm.endsWith('/bryantlabs agent')
  )
}

/** User explicitly wants to edit the BLAI IDE itself (not scaffold a new user app). */
export function isExplicitBlaiIdeWorkObjective(objective: string): boolean {
  const t = objective.trim()
  if (!t) return false
  if (isGreenfieldCreatePrompt(t)) return false
  return (
    /\b(?:work on|fix|debug|update|modify|refactor|improve|change)\s+(?:blai|bryantlabs\s+agent|the\s+agent\s+app|this\s+agent)\b/i.test(
      t
    ) ||
    /\b(?:blai|bryantlabs)\s+agent\s+(?:source|codebase|repo|ui|interface)\b/i.test(t) ||
    /\b(?:in|inside)\s+(?:blai|the\s+agent)\s+(?:source|repo|code|src)\b/i.test(t) ||
    /\bedit(?:ing)?\s+(?:the\s+)?(?:blai|agent)\s+(?:shell|ide|interface)\b/i.test(t)
  )
}

export function shouldIsolateGreenfieldInChildProject(
  repoPath: string,
  objective: string
): boolean {
  if (!isBlaiIdeWorkspace(repoPath)) return false
  if (isExplicitBlaiIdeWorkObjective(objective)) return false
  return isGreenfieldCreatePrompt(objective)
}

function slugifyChildProjectName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  return slug || 'new-app'
}

const GENERIC_APP_NAME_SLUGS = new Set([
  'production',
  'app',
  'new',
  'simple',
  'basic',
  'full',
  'complete',
  'mobile-first',
  'mobile',
])

function cleanCapturedAppName(raw: string): string {
  return raw
    .replace(/\bfrom\s+scratch\b/i, '')
    .replace(/\b(?:production[- ]ready|mobile[- ]first)\b/gi, '')
    .trim()
}

function inferProductSlugFromObjective(t: string): string | null {
  const expense = t.match(/\bexpense\s+tracker\b/i)
  if (expense) return 'expense-tracker'
  const tracker = t.match(/\b([a-z][a-z0-9]*(?:\s+[a-z][a-z0-9]*)?)\s+tracker\b/i)
  if (tracker?.[1] && !GENERIC_APP_NAME_SLUGS.has(tracker[1].toLowerCase())) {
    return slugifyChildProjectName(tracker[1])
  }
  const namedProduct = t.match(
    /\b(?:for|called|named)\s+(?:an?\s+)?([a-z][\w\s-]{2,40}?)(?:\s+app)?\b/i
  )
  if (namedProduct?.[1]) {
    const slug = slugifyChildProjectName(cleanCapturedAppName(namedProduct[1]))
    if (!GENERIC_APP_NAME_SLUGS.has(slug)) return slug
  }
  return null
}

function finalizeChildProjectSlug(candidate: string, objective: string): string {
  const slug = slugifyChildProjectName(cleanCapturedAppName(candidate))
  if (!GENERIC_APP_NAME_SLUGS.has(slug)) return slug
  return inferProductSlugFromObjective(objective) ?? slug
}

/** Infer a stable folder name under projects/ from the user prompt. */
export function inferGreenfieldChildProjectSlug(objective: string): string {
  const t = objective.trim()
  const productSlug = inferProductSlugFromObjective(t)
  const buildApp = t.match(
    /\b(?:build|create|start|scaffold|make)\s+(?:a\s+)?(?:new\s+)?(?:production[- ]ready\s+)?(?:mobile[- ]first\s+)?(.+?)\s+app\b/i
  )
  if (buildApp?.[1]) {
    return finalizeChildProjectSlug(buildApp[1], t)
  }
  const buildMvp = t.match(
    /\b(?:build|create|start|scaffold|make)\s+(?:a\s+)?(?:new\s+)?(?:simple\s+)?(.+?)\s+mvp\b/i
  )
  if (buildMvp?.[1]) {
    return finalizeChildProjectSlug(buildMvp[1], t)
  }
  const buildProject = t.match(
    /\b(?:build|create|start|scaffold|make)\s+(?:a\s+)?(?:new\s+)?(.+?)\s+project\b/i
  )
  if (buildProject?.[1]) {
    return finalizeChildProjectSlug(buildProject[1], t)
  }
  const named = t.match(
    /\b(?:build|create|make)\s+(?:a\s+)?(?:simple\s+)?([a-z][\w\s-]{2,48}?)(?:\s+from\s+scratch)?\b/i
  )
  if (named?.[1]) {
    return finalizeChildProjectSlug(named[1], t)
  }
  return productSlug ?? 'new-app'
}

export function getGreenfieldChildProjectRelDir(objective: string): string {
  const slug = inferGreenfieldChildProjectSlug(objective)
  return `${GREENFIELD_CHILD_PROJECTS_DIR}/${slug}`
}

export function isUnderGreenfieldChildProject(
  path: string,
  childRelDir?: string
): boolean {
  const norm = normalizeRepoPath(path) ?? path
  if (norm === GREENFIELD_CHILD_PROJECTS_DIR) return true
  if (norm.startsWith(`${GREENFIELD_CHILD_PROJECTS_DIR}/`)) {
    if (!childRelDir) return true
    return norm === childRelDir || norm.startsWith(`${childRelDir}/`)
  }
  return false
}

export interface GreenfieldChildProjectTarget {
  blaiWorkspaceRoot: string
  childRelDir: string
  childCwd: string
}

export function resolveGreenfieldChildProjectTarget(
  repoPath: string,
  objective: string
): GreenfieldChildProjectTarget | null {
  if (!shouldIsolateGreenfieldInChildProject(repoPath, objective)) return null
  const blaiWorkspaceRoot = repoPath.replace(/\/+$/, '')
  const childRelDir = getGreenfieldChildProjectRelDir(objective)
  return {
    blaiWorkspaceRoot,
    childRelDir,
    childCwd: `${blaiWorkspaceRoot}/${childRelDir}`,
  }
}

/** Absolute cwd for npm/tsc/build/preview when generating inside BLAI. */
export function resolveGreenfieldChildProjectCwd(
  repoPath: string,
  objective: string
): string | null {
  return resolveGreenfieldChildProjectTarget(repoPath, objective)?.childCwd ?? null
}

export function prefixPathForGreenfieldChildProject(
  path: string,
  childRelDir: string
): string {
  const norm = normalizeRepoPath(path) ?? path
  if (isUnderGreenfieldChildProject(norm, childRelDir)) return norm
  if (
    norm.startsWith('src/') ||
    norm === 'src' ||
    norm === 'package.json' ||
    norm === 'vite.config.ts' ||
    norm === 'tsconfig.json' ||
    norm === 'index.html'
  ) {
    return `${childRelDir}/${norm}`
  }
  return norm
}

export function rewriteGreenfieldPathsForChildProject(
  paths: string[],
  repoPath: string,
  objective: string
): string[] {
  const target = resolveGreenfieldChildProjectTarget(repoPath, objective)
  if (!target) return paths
  return [
    ...new Set(
      paths.map((p) => prefixPathForGreenfieldChildProject(p, target.childRelDir))
    ),
  ]
}

const BLAI_ROOT_PROTECTED = [
  /^src(\/|$)/,
  /^package\.json$/,
  /^vite\.config\.(ts|js|mjs|cjs)$/,
  /^tsconfig(\.app|\.node)?\.json$/,
  /^index\.html$/,
  /^electron(\/|$)/,
]

/** Block greenfield writes into BLAI IDE root when the run targets a child project. */
export function isForbiddenBlaiRootAppWrite(
  repoPath: string,
  filePath: string,
  objective: string
): boolean {
  const target = resolveGreenfieldChildProjectTarget(repoPath, objective)
  if (!target) return false
  const norm = normalizeRepoPath(filePath) ?? filePath
  if (isUnderGreenfieldChildProject(norm, target.childRelDir)) return false
  return BLAI_ROOT_PROTECTED.some((re) => re.test(norm))
}

export function formatGreenfieldChildProjectLog(target: GreenfieldChildProjectTarget): string {
  return [
    `greenfieldChildProject=${target.childRelDir}`,
    `greenfieldChildCwd=${target.childCwd}`,
  ].join(' ')
}

/** Use only paths under projects/<slug> when deciding if the child app needs scaffold. */
export function filterFileMapToChildProject(
  fileMap: ProjectFileMap,
  childRelDir: string
): ProjectFileMap {
  const base = childRelDir.replace(/\/+$/, '')
  const prefix = `${base}/`
  const existingPaths = new Set<string>()
  for (const p of fileMap.existingPaths) {
    const norm = normalizeRepoPath(p) ?? p
    if (norm === base) continue
    if (norm.startsWith(prefix)) {
      existingPaths.add(norm.slice(prefix.length))
    }
  }
  return { ...fileMap, existingPaths }
}
