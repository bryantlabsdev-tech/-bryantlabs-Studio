import type { ProjectFileMap } from '@/lib/agent/project-file-map'

export type WorkspaceStackKind =
  | 'empty'
  | 'vite_react_ts'
  | 'vite_react_js'
  | 'existing_react'
  | 'unknown'

export interface WorkspaceStackSnapshot {
  kind: WorkspaceStackKind
  hasPackageJson: boolean
  hasViteConfig: boolean
  hasAppEntry: boolean
  hasIndexCss: boolean
  fileCount: number
  needsViteScaffold: boolean
}

function pathSetHas(paths: Set<string>, pattern: RegExp): boolean {
  for (const p of paths) {
    if (pattern.test(p.replace(/\\/g, '/'))) return true
  }
  return false
}

export function detectWorkspaceStack(
  fileMap: Pick<ProjectFileMap, 'existingPaths'>,
  opts?: { hasPackageJson?: boolean }
): WorkspaceStackSnapshot {
  const paths = fileMap.existingPaths
  const hasPackageJson =
    opts?.hasPackageJson ?? pathSetHas(paths, /^package\.json$/i)
  const hasViteConfig = pathSetHas(paths, /^vite\.config\.(ts|js|mts|mjs)$/i)
  const hasAppEntry = pathSetHas(paths, /^src\/App\.(tsx|jsx)$/i)
  const hasIndexCss = pathSetHas(
    paths,
    /^src\/index\.css$|^src\/App\.css$/i
  )
  const fileCount = paths.size

  let kind: WorkspaceStackKind = 'unknown'
  if (fileCount <= 2 && !hasPackageJson && !hasAppEntry) {
    kind = 'empty'
  } else if (hasViteConfig && hasAppEntry && pathSetHas(paths, /tsconfig/i)) {
    kind = 'vite_react_ts'
  } else if (hasViteConfig && hasAppEntry) {
    kind = 'vite_react_js'
  } else if (hasAppEntry || hasPackageJson) {
    kind = 'existing_react'
  } else if (fileCount === 0) {
    kind = 'empty'
  }

  const needsViteScaffold =
    kind === 'empty' || (!hasPackageJson && !hasAppEntry && fileCount < 6)

  return {
    kind,
    hasPackageJson,
    hasViteConfig,
    hasAppEntry,
    hasIndexCss,
    fileCount,
    needsViteScaffold,
  }
}

export function formatWorkspaceStackLog(snapshot: WorkspaceStackSnapshot): string {
  return [
    `workspaceStack=${snapshot.kind}`,
    `hasPackageJson=${snapshot.hasPackageJson}`,
    `hasViteConfig=${snapshot.hasViteConfig}`,
    `hasAppEntry=${snapshot.hasAppEntry}`,
    `fileCount=${snapshot.fileCount}`,
    `needsViteScaffold=${snapshot.needsViteScaffold}`,
  ].join(' ')
}
