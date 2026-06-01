/** Max length for a single path segment (folder name). */
export const MAX_PROJECT_FOLDER_NAME = 32

/** Guard total absolute path length before mkdir (macOS NAME_MAX / PATH_MAX safe margin). */
export const MAX_PROJECT_ABSOLUTE_PATH = 240

const FILLER_WORDS = new Set([
  'a',
  'an',
  'the',
  'me',
  'my',
  'our',
  'your',
  'new',
  'full',
  'simple',
  'basic',
  'complete',
  'beautiful',
  'modern',
  'sleek',
  'responsive',
  'interactive',
  'professional',
  'custom',
  'advanced',
  'powerful',
  'smart',
  'amazing',
  'awesome',
  'best',
  'great',
  'cool',
  'nice',
  'clean',
  'minimal',
  'polished',
  'production',
  'ready',
  'stack',
  'using',
  'use',
  'from',
  'scratch',
])

const TRAILING_NOISE = new Set(['app', 'application', 'project', 'website', 'site', 'page', 'tool'])

const COMMAND_PREFIX =
  /^(?:create|build|make|scaffold|generate|start|i\s+want)\s+(?:me\s+)?(?:a\s+)?(?:an\s+)?/i

/** Derive a short folder slug from a natural-language build request. */
export function extractShortProjectName(request: string): string {
  const raw = request.trim()
  if (!raw) return 'new-app'

  let s = raw.toLowerCase().replace(/\s+/g, ' ')
  s = s.replace(COMMAND_PREFIX, '')
  s = s.split(/\s+with\s+/i)[0] ?? s
  s = s.split(/\s+(?:that|including|featuring|having)\s+/i)[0] ?? s
  s = s.replace(/[.!?]+$/g, '').trim()

  const typed = detectTypedProjectSlug(s)
  if (typed) return sanitizeProjectFolderName(typed)

  const words = meaningfulTokens(s)
  while (words.length && TRAILING_NOISE.has(words[words.length - 1])) {
    words.pop()
  }

  const slug = sanitizeProjectFolderName(words.slice(0, 3).join('-'))
  return slug || 'new-app'
}

function detectTypedProjectSlug(s: string): string | null {
  if (/\b(?:calculator|calc)\b/.test(s)) return 'calculator'
  if (/\btodo(?:\s*list)?\b/.test(s)) return 'todo'
  if (/\bportfolio\b/.test(s)) return 'portfolio'

  const landingFor = s.match(/\blanding\s+page\s+for\s+([a-z0-9][a-z0-9\s-]{0,40})/i)
  if (landingFor?.[1]) {
    const brand = sanitizeProjectFolderName(
      landingFor[1].trim().split(/\s+/).filter((w) => !FILLER_WORDS.has(w)).slice(0, 2).join('-')
    )
    if (brand && brand !== 'new-app') return truncateSlug(`${brand}-landing`)
  }
  if (/\blanding(?:\s+page)?\b/.test(s)) return 'landing'

  const namedDashboard = s.match(/\b([a-z][a-z0-9]{1,18})\s+dashboard\b/)
  if (namedDashboard?.[1] && !FILLER_WORDS.has(namedDashboard[1])) {
    return truncateSlug(`${namedDashboard[1]}-dashboard`)
  }
  if (/\bdashboard\b/.test(s)) return 'dashboard'

  if (/\b(?:web\s+)?app\b/.test(s) && wordsBeforeApp(s).length) {
    return sanitizeProjectFolderName(wordsBeforeApp(s).slice(0, 2).join('-'))
  }

  return null
}

function wordsBeforeApp(s: string): string[] {
  const idx = s.search(/\b(?:web\s+)?app\b/)
  if (idx <= 0) return []
  return meaningfulTokens(s.slice(0, idx))
}

function meaningfulTokens(s: string): string[] {
  return s
    .replace(/[/\\?%*:|"<>#@!.'",()[\]{}]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9-]/g, ''))
    .filter((w) => w.length > 1 && !FILLER_WORDS.has(w))
}

function truncateSlug(slug: string): string {
  const s = sanitizeProjectFolderName(slug)
  if (s.length <= MAX_PROJECT_FOLDER_NAME) return s
  return s.slice(0, MAX_PROJECT_FOLDER_NAME).replace(/-+$/, '') || 'new-app'
}

/** Lowercase kebab-case folder name; max 32 chars; no repeated dashes. */
export function sanitizeProjectFolderName(name: string): string {
  let s = name
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[/\\?%*:|"<>#@!.'",()[\]{}]/g, ' ')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')

  if (!s) return 'new-app'
  if (s.length > MAX_PROJECT_FOLDER_NAME) {
    s = s.slice(0, MAX_PROJECT_FOLDER_NAME).replace(/-+$/, '')
  }
  return s || 'new-app'
}

export interface ProjectFolderNameValidation {
  ok: boolean
  name: string
  error?: string
  wasTruncated?: boolean
}

export function validateProjectFolderName(name: string): ProjectFolderNameValidation {
  const trimmed = name.trim()
  if (!trimmed) {
    return { ok: false, name: 'new-app', error: 'Project name is required.' }
  }

  const sanitized = sanitizeProjectFolderName(trimmed)
  if (!sanitized || sanitized === 'new-app' && trimmed.replace(/[^a-z0-9]/gi, '').length < 2) {
    return {
      ok: false,
      name: sanitized,
      error: 'Use letters or numbers for the project name (max 32 characters).',
    }
  }

  if (sanitized.length > MAX_PROJECT_FOLDER_NAME) {
    return {
      ok: false,
      name: sanitized.slice(0, MAX_PROJECT_FOLDER_NAME),
      error: `Project name must be ${MAX_PROJECT_FOLDER_NAME} characters or fewer.`,
      wasTruncated: true,
    }
  }

  const rawSlug = trimmed
    .toLowerCase()
    .replace(/[/\\?%*:|"<>]/g, '')
    .replace(/\s+/g, '-')
  const wasTruncated =
    rawSlug.length > MAX_PROJECT_FOLDER_NAME ||
    sanitizeProjectFolderName(rawSlug) !== sanitized && trimmed.length > sanitized.length + 4

  return { ok: true, name: sanitized, wasTruncated }
}

export function validateProjectAbsolutePath(
  parentFolder: string,
  folderName: string
): { ok: boolean; absolutePath?: string; error?: string; name?: string } {
  const folder = validateProjectFolderName(folderName)
  if (!folder.ok) {
    return { ok: false, error: folder.error, name: folder.name }
  }

  if (!parentFolder.trim()) {
    return { ok: false, error: 'Choose a parent folder first.' }
  }

  const absolutePath = joinProjectPath(parentFolder.trim(), folder.name)
  if (absolutePath.length > MAX_PROJECT_ABSOLUTE_PATH) {
    return {
      ok: false,
      error: `Project path is too long (${absolutePath.length} characters). Use a shorter name or parent folder.`,
      name: folder.name,
    }
  }

  return { ok: true, absolutePath, name: folder.name }
}

/** Human-readable title from a folder slug (e.g. calculator → Calculator). */
export function displayNameFromSlug(slug: string): string {
  const s = sanitizeProjectFolderName(slug)
  if (!s || s === 'new-app') return 'New App'
  return s
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

/** True when a naive take of the whole prompt would exceed safe folder limits. */
function joinProjectPath(parent: string, child: string): string {
  const sep = parent.includes('\\') ? '\\' : '/'
  return `${parent.replace(/[/\\]+$/, '')}${sep}${child}`
}

export function wouldOversizeFolderFromPrompt(request: string): boolean {
  const naive = request
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase()
  return naive.length > MAX_PROJECT_FOLDER_NAME
}
