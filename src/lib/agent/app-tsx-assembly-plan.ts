import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export interface AppAssemblyPlan {
  appPath: string
  componentPaths: string[]
  libPaths: string[]
  typesPath?: string
  componentNames: string[]
}

export function componentNameFromPath(path: string): string {
  const base = path.split('/').pop() ?? path
  return base.replace(/\.(tsx|jsx)$/i, '')
}

/** Relative import path from src/App.tsx to another src file. */
export function relativeImportPathFromApp(
  appPath: string,
  targetPath: string
): string {
  const app = normalizeRepoPath(appPath) || appPath
  const target = normalizeRepoPath(targetPath) || targetPath
  const appDir = app.includes('/') ? app.slice(0, app.lastIndexOf('/')) : ''
  const prefix = appDir ? `${appDir}/` : ''
  let rel = target.startsWith(prefix) ? target.slice(prefix.length) : target
  if (!rel.startsWith('.')) rel = `./${rel}`
  let withoutExt = rel.replace(/\.(tsx|ts|jsx|js)$/i, '')
  if (withoutExt.endsWith('/index')) {
    withoutExt = withoutExt.slice(0, -'/index'.length)
  }
  return withoutExt
}

export function buildAppAssemblyPlan(plannedPaths: string[]): AppAssemblyPlan | null {
  const normalized = [
    ...new Set(
      plannedPaths.map((p) => normalizeRepoPath(p)).filter((p): p is string => !!p)
    ),
  ]
  const appPath = normalized.find((p) => isMainAppEntryPath(p))
  if (!appPath) return null

  const componentPaths = normalized
    .filter((p) => /\/components\/[^/]+\.tsx$/i.test(p))
    .sort()
  if (!componentPaths.length) return null

  const libPaths = normalized
    .filter((p) => /\/lib\/[^/]+\.ts$/i.test(p))
    .sort()

  const typesPath = normalized.find((p) =>
    /\/types\/index\.ts$/i.test(p)
  ) ?? normalized.find((p) => /\/types\.ts$/i.test(p))

  return {
    appPath,
    componentPaths,
    libPaths,
    typesPath,
    componentNames: componentPaths.map(componentNameFromPath),
  }
}
