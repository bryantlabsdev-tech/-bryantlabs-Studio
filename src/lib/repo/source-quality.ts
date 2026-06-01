/**
 * Classify repo paths as real source vs generated/build artifacts.
 * Used at scan time (skip indexing) and search time (rank/filter results).
 */

const IGNORED_PATH_REGEXES: RegExp[] = [
  /\/\.next(\/|$)/,
  /\/_next(\/|$)/,
  /\/public\/_next(\/|$)/,
  /\/static\/chunks(\/|$)/,
  /\/chunks\/[a-f0-9]{8,}/i,
  /android\/app\/src\/main\/assets(\/|$)/,
  /ios\/App\/[^/]+\/www(\/|$)/,
  /\/www\/_next(\/|$)/,
  /\/\.expo(\/|$)/,
  /\/generated(\/|$)/,
  /\/__generated__(\/|$)/,
  /\/\.turbo(\/|$)/,
  /\/\.cache(\/|$)/,
  /\/out\/_next(\/|$)/,
  /\/vercel\/output(\/|$)/,
  /\/storybook-static(\/|$)/,
  /\/playwright-report(\/|$)/,
  /\/test-results(\/|$)/,
  /\/\.gradle(\/|$)/,
  /\/DerivedData(\/|$)/,
  /\/xcuserdata(\/|$)/,
  /\/\.dart_tool(\/|$)/,
  /\/build\/web(\/|$)/,
  /\/capacitor-cordova-android-plugins(\/|$)/,
]

const GENERATED_FILE_REGEXES: RegExp[] = [
  /\.chunk\.[cm]?js$/i,
  /\.chunk\.css$/i,
  /-bundle\.[cm]?js$/i,
  /\.min\.[cm]?js$/i,
  /\.min\.css$/i,
  /\.map$/,
  /^webpack\./i,
  /^main-[a-f0-9]+\.js$/i,
  /^framework-[a-f0-9]+\.js$/i,
  /^polyfills-[a-f0-9]+\.js$/i,
  /^app-[a-f0-9]+\.js$/i,
  /^\d+-[a-f0-9]+\.js$/i,
]

/** Path prefixes / roots that are real project source */
const SOURCE_ROOT_PATTERNS: { test: (p: string) => boolean; boost: number }[] = [
  { test: (p) => /^app\//.test(p) || /\/app\//.test(p), boost: 28 },
  { test: (p) => /^src\//.test(p) || /\/src\//.test(p), boost: 28 },
  { test: (p) => /^components\//.test(p) || /\/components\//.test(p), boost: 26 },
  { test: (p) => /^lib\//.test(p) || /\/lib\//.test(p), boost: 24 },
  { test: (p) => /^hooks\//.test(p) || /\/hooks\//.test(p), boost: 24 },
  { test: (p) => /^pages\//.test(p) || /\/pages\//.test(p), boost: 24 },
  { test: (p) => /^utils\//.test(p) || /\/utils\//.test(p), boost: 20 },
  { test: (p) => /^services\//.test(p) || /\/services\//.test(p), boost: 20 },
  { test: (p) => /^store\//.test(p) || /\/store\//.test(p), boost: 20 },
  { test: (p) => /^types\//.test(p) || /\/types\//.test(p), boost: 20 },
  { test: (p) => /^supabase\//.test(p) || /\/supabase\//.test(p), boost: 22 },
  { test: (p) => /^api\//.test(p) || /\/api\//.test(p), boost: 20 },
  { test: (p) => /^features\//.test(p) || /\/features\//.test(p), boost: 20 },
  { test: (p) => /^modules\//.test(p) || /\/modules\//.test(p), boost: 18 },
  { test: (p) => p === 'package.json' || p.endsWith('/package.json'), boost: 22 },
  { test: (p) => /^readme\.md$/i.test(p.split('/').pop() ?? ''), boost: 20 },
  { test: (p) => /\/(tsconfig|vite\.config|next\.config|tailwind\.config|app\.config)/.test(p), boost: 18 },
]

export type SourceTier = 'source' | 'generated'

export function normalizeRepoPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '')
}

export function isGeneratedOrBuildArtifact(path: string): boolean {
  const p = normalizeRepoPath(path).toLowerCase()
  const fileName = p.split('/').pop() ?? p

  if (IGNORED_PATH_REGEXES.some((re) => re.test(p))) return true
  if (p.includes('/_next/')) return true
  if (p.includes('/static/chunks')) return true
  if (p.includes('android/app/src/main/assets')) return true
  if (GENERATED_FILE_REGEXES.some((re) => re.test(fileName))) return true

  // Webview / hybrid bundled web roots
  if (/\/assets\/public\//.test(p)) return true
  if (/\/www\/static\//.test(p)) return true

  return false
}

export function classifySourceTier(path: string): SourceTier {
  return isGeneratedOrBuildArtifact(path) ? 'generated' : 'source'
}

export function getSourcePriorityBoost(path: string): number {
  if (isGeneratedOrBuildArtifact(path)) return -100

  const p = normalizeRepoPath(path).toLowerCase()
  let boost = 0

  for (const { test, boost: b } of SOURCE_ROOT_PATTERNS) {
    if (test(p)) boost = Math.max(boost, b)
  }

  // Penalize nested vendor-like paths without excluding valid lib/
  if (/\/vendor\//.test(p) || /\/third_party\//.test(p)) boost -= 30

  return boost
}

export function isPrioritySourcePath(path: string): boolean {
  return getSourcePriorityBoost(path) >= 18
}
