import { normalizeRepoPath } from '@/lib/repo/source-quality'

function relatedFileContent(
  relatedFiles: Record<string, string> | undefined,
  suffix: string
): string | undefined {
  if (!relatedFiles) return undefined
  const target = suffix.toLowerCase()
  for (const [path, content] of Object.entries(relatedFiles)) {
    const norm = (normalizeRepoPath(path) || path).toLowerCase()
    if (norm === target || norm.endsWith(`/${target}`)) return content
  }
  return undefined
}

export function inferAuthLoginParamCount(authSource: string): number {
  const match = authSource.match(/export\s+function\s+login\s*\(([^)]*)\)/)
  if (!match?.[1]?.trim()) return 1
  return match[1].split(',').filter((p) => p.trim()).length
}

export function authLoginReturnsBoolean(authSource: string): boolean {
  return /export\s+function\s+login\s*\([^)]*\)\s*:\s*boolean\b/.test(authSource)
}

/** AuthScreen treats login() as boolean (if (login(...))) instead of AuthUser. */
function authScreenUsesLoginAsBoolean(authScreenContent: string): boolean {
  if (/onLogin\s*\(\s*login\s*\(/.test(authScreenContent)) return false
  if (/export\s+function\s+login\s*\(/.test(authScreenContent)) return false
  return (
    /\bconst\s+\w+\s*=\s*login\s*\(/.test(authScreenContent) ||
    /\bif\s*\(\s*!?\s*login\s*\(/.test(authScreenContent)
  )
}

/** login(user, password) when auth.ts only accepts username. */
function authScreenPassesTwoArgLogin(authScreenContent: string): boolean {
  if (/onLogin\s*\(\s*login\s*\(/.test(authScreenContent)) return false
  return /(?:^|[^\w])login\s*\(\s*[^,)]+,\s*[^)]+\)/.test(authScreenContent)
}

export function validateAuthScreenAgainstAuthLib(
  authScreenContent: string,
  authLibContent: string
): string[] {
  const errors: string[] = []
  const paramCount = inferAuthLoginParamCount(authLibContent)
  const returnsBoolean = authLoginReturnsBoolean(authLibContent)

  if (paramCount === 1) {
    if (authScreenPassesTwoArgLogin(authScreenContent)) {
      errors.push(
        'greenfield_policy_auth_login_arity: auth.ts login(username) takes one argument — do not pass password'
      )
    }
    if (!returnsBoolean && authScreenUsesLoginAsBoolean(authScreenContent)) {
      errors.push(
        'greenfield_policy_auth_login_return: login() returns AuthUser — use onLogin(login(username)) or pass the user to onLogin'
      )
    }
  }

  return errors
}

export function validateGreenfieldCrossFile(
  path: string,
  content: string,
  relatedFiles?: Record<string, string>
): string[] {
  const norm = normalizeRepoPath(path) || path
  const errors: string[] = []

  if (/\/AuthScreen\.tsx$/i.test(norm)) {
    const authLib = relatedFileContent(relatedFiles, 'src/lib/auth.ts')
    if (authLib) {
      errors.push(...validateAuthScreenAgainstAuthLib(content, authLib))
    }
  }

  return errors
}
