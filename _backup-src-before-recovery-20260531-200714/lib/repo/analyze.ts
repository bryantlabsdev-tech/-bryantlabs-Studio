import type { RepoFileRecord, RepoFileRole } from '@/types/repo'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export interface RawFileAnalysis {
  path: string
  role: RepoFileRole
  importsRaw: string[]
  importsResolved: string[]
  exports: string[]
  components: string[]
  hooksUsed: string[]
  hooksDefined: string[]
  servicesUsed: string[]
  stateSignals: string[]
  eventSignals: string[]
}

const IMPORT_RE =
  /import\s+(?:type\s+)?(?:(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g

const REQUIRE_RE = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g

const EXPORT_FN_RE =
  /export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Z][A-Za-z0-9_]*)/g
const EXPORT_CONST_COMP_RE =
  /export\s+(?:default\s+)?const\s+([A-Z][A-Za-z0-9_]*)\s*[=:]/g
const EXPORT_NAMED_RE = /export\s+(?:\{([^}]+)\}|(?:type|interface)\s+(\w+))/g

const HOOK_USE_RE = /\b(use[A-Z][A-Za-z0-9_]*)\s*\(/g
const HOOK_DEF_RE = /(?:export\s+)?function\s+(use[A-Z][A-Za-z0-9_]*)\s*\(/g
const HOOK_EXPORT_RE = /export\s+(?:const|function)\s+(use[A-Z][A-Za-z0-9_]*)/g

const SERVICE_RE =
  /\b([A-Z][A-Za-z0-9_]*Service)\b|\b(fetch|axios|supabase)\s*[.(]/g

const STATE_RE =
  /\b(useState|useReducer|useContext|useSyncExternalStore)\b|create\s*\(\s*|zustand|jotai|redux|createContext\s*\(/gi

const EVENT_RE =
  /\b(on[A-Z][A-Za-z0-9_]*)\s*=|addEventListener\s*\(\s*['"]([^'"]+)['"]|\.dispatch\s*\(|emit\s*\(/g

function inferRole(path: string, content: string): RepoFileRole {
  const p = path.toLowerCase()
  if (/\/pages?\//.test(p) || /^pages\//.test(p) || /\/app\/.*\/page\.(tsx|jsx)$/.test(p))
    return 'page'
  if (/\/hooks?\//.test(p) || /^hooks\//.test(p) || /\bfunction\s+use[A-Z]/.test(content))
    return 'hook'
  if (/\/services?\//.test(p) || /service\.(ts|js)$/.test(p) || /\/api\//.test(p))
    return 'service'
  if (/\/store\//.test(p) || /store\.(ts|js)$/.test(p) || /zustand|createContext/.test(content))
    return 'store'
  if (/\/components?\//.test(p) || /^components\//.test(p)) return 'component'
  if (/package\.json|tsconfig|vite\.config|next\.config/.test(p)) return 'config'
  if (/\bexport\s+default\s+function\s+[A-Z]/.test(content) || /\bexport\s+function\s+[A-Z]/.test(content))
    return 'component'
  return 'unknown'
}

function unique(arr: string[]): string[] {
  return [...new Set(arr)]
}

function extractImports(content: string): string[] {
  const specs: string[] = []
  let m: RegExpExecArray | null
  IMPORT_RE.lastIndex = 0
  while ((m = IMPORT_RE.exec(content)) !== null) {
    const s = m[1] || m[2]
    if (s) specs.push(s)
  }
  REQUIRE_RE.lastIndex = 0
  while ((m = REQUIRE_RE.exec(content)) !== null) {
    if (m[1]) specs.push(m[1])
  }
  return unique(specs)
}

function extractExports(content: string): string[] {
  const names: string[] = []
  let m: RegExpExecArray | null
  EXPORT_FN_RE.lastIndex = 0
  while ((m = EXPORT_FN_RE.exec(content)) !== null) names.push(m[1])
  EXPORT_CONST_COMP_RE.lastIndex = 0
  while ((m = EXPORT_CONST_COMP_RE.exec(content)) !== null) names.push(m[1])
  EXPORT_NAMED_RE.lastIndex = 0
  while ((m = EXPORT_NAMED_RE.exec(content)) !== null) {
    if (m[1]) {
      m[1].split(',').forEach((part) => {
        const n = part.trim().split(/\s+as\s+/)[0].trim()
        if (n && /^[A-Za-z_]/.test(n)) names.push(n)
      })
    }
    if (m[2]) names.push(m[2])
  }
  if (/export\s+default/.test(content) && names.length === 0) names.push('default')
  return unique(names)
}

function extractComponents(content: string, exports: string[]): string[] {
  const comps = exports.filter((e) => /^[A-Z]/.test(e) && e !== 'default')
  const fnComps: string[] = []
  const fnRe = /function\s+([A-Z][A-Za-z0-9_]*)\s*\(/g
  let m: RegExpExecArray | null
  while ((m = fnRe.exec(content)) !== null) fnComps.push(m[1])
  return unique([...comps, ...fnComps])
}

function extractHooksUsed(content: string): string[] {
  const hooks: string[] = []
  let m: RegExpExecArray | null
  HOOK_USE_RE.lastIndex = 0
  while ((m = HOOK_USE_RE.exec(content)) !== null) hooks.push(m[1])
  return unique(hooks)
}

function extractHooksDefined(content: string): string[] {
  const hooks: string[] = []
  let m: RegExpExecArray | null
  HOOK_DEF_RE.lastIndex = 0
  while ((m = HOOK_DEF_RE.exec(content)) !== null) hooks.push(m[1])
  HOOK_EXPORT_RE.lastIndex = 0
  while ((m = HOOK_EXPORT_RE.exec(content)) !== null) hooks.push(m[1])
  return unique(hooks)
}

function extractServices(content: string, path: string): string[] {
  const found: string[] = []
  let m: RegExpExecArray | null
  SERVICE_RE.lastIndex = 0
  while ((m = SERVICE_RE.exec(content)) !== null) {
    if (m[1]) found.push(m[1])
    else if (m[0]) found.push(m[0].split(/[.(]/)[0])
  }
  if (/\/services?\//.test(path)) {
    const base = path.split('/').pop()?.replace(/\.\w+$/, '') ?? ''
    if (base) found.push(base)
  }
  return unique(found)
}

function extractStateSignals(content: string): string[] {
  const signals: string[] = []
  let m: RegExpExecArray | null
  STATE_RE.lastIndex = 0
  while ((m = STATE_RE.exec(content)) !== null) {
    signals.push(m[0])
  }
  const ctxRe = /useContext\s*\(\s*([A-Za-z0-9_]+)/g
  while ((m = ctxRe.exec(content)) !== null) signals.push(`useContext:${m[1]}`)
  const storeRe = /(?:useStore|use\w+Store)\s*\(/g
  while ((m = storeRe.exec(content)) !== null) signals.push(m[0].replace('(', ''))
  return unique(signals).slice(0, 12)
}

function extractEventSignals(content: string): string[] {
  const events: string[] = []
  let m: RegExpExecArray | null
  EVENT_RE.lastIndex = 0
  while ((m = EVENT_RE.exec(content)) !== null) {
    events.push(m[1] || m[2] || m[0].slice(0, 24))
  }
  const handlerRe = /(?:const|function)\s+([a-z][A-Za-z0-9_]*)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/g
  while ((m = handlerRe.exec(content)) !== null) {
    if (/handle|click|submit|press|change|select/i.test(m[1])) events.push(`handler:${m[1]}`)
  }
  return unique(events).slice(0, 12)
}

export function analyzeFile(
  file: RepoFileRecord,
  resolveImport: (from: string, spec: string) => string | null
): RawFileAnalysis {
  const path = normalizeRepoPath(file.path)
  const content = file.content
  const importsRaw = extractImports(content)
  const importsResolved = unique(
    importsRaw.map((s) => resolveImport(path, s)).filter((p): p is string => !!p)
  )
  const exports = extractExports(content)

  return {
    path,
    role: inferRole(path, content),
    importsRaw,
    importsResolved,
    exports,
    components: extractComponents(content, exports),
    hooksUsed: extractHooksUsed(content),
    hooksDefined: extractHooksDefined(content),
    servicesUsed: extractServices(content, path),
    stateSignals: extractStateSignals(content),
    eventSignals: extractEventSignals(content),
  }
}
