import { isAppEntryFile } from '@/lib/agent/app-creation-fallback'
import { inferGreenfieldChildProjectSlug } from '@/lib/agent/greenfield-child-project'
import {
  buildAppTsxStrictRetryPromptLines,
  extractTsxMisparseTypeName,
  isTsxTypeNameJsxMisparseError,
  MAX_APP_TSX_STRICT_PROVIDER_RETRIES,
} from '@/lib/agent/app-tsx-type-misparse-recovery'
import { validateAppEntryTsxFullContent } from '@/lib/agent/app-tsx-full-content'
import { requiresGreenfieldAppIntegration } from '@/lib/agent/app-tsx-greenfield-placeholder'
import { SINGLE_FILE_PARSE_FAILED } from '@/lib/agent/ollama-raw-file-generation'

export function formatAppTsxStrictRetryLog(attempt: number, reason: string): string {
  return `appTsxStrictRetry=true attempt=${attempt} reason=${reason}`
}

export function formatAppTsxDeterministicFallbackLog(): string {
  return 'appTsxDeterministicFallback=true reason=tsx_type_misparse_exhausted'
}

export interface AppTsxRecoveryState {
  strictAttempts: number
}

export function createAppTsxRecoveryState(): AppTsxRecoveryState {
  return { strictAttempts: 0 }
}

export function shouldUseAppTsxStrictRetryInsteadOfGeneric(errors: string[]): boolean {
  return isTsxTypeNameJsxMisparseError(errors)
}

export function canAttemptAppTsxStrictProviderRetry(state: AppTsxRecoveryState): boolean {
  return state.strictAttempts < MAX_APP_TSX_STRICT_PROVIDER_RETRIES
}

export function recordAppTsxStrictProviderRetry(state: AppTsxRecoveryState): number {
  state.strictAttempts += 1
  return state.strictAttempts
}

export function buildAppTsxStrictRetryValidationErrors(
  priorErrors: string[]
): string[] {
  return [
    ...buildAppTsxStrictRetryPromptLines(extractTsxMisparseTypeName(priorErrors)),
    ...priorErrors,
  ]
}

/** Minimal valid shell when model output cannot be parsed as TSX. */
export function buildDeterministicGreenfieldAppShell(objective: string): string {
  const slug = inferGreenfieldChildProjectSlug(objective)
  const title = slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
  return `import { useState } from 'react'

export default function App() {
  const [ready] = useState(true)

  return (
    <div className="app-shell">
      <header>
        <h1>${title}</h1>
        <p>{ready ? 'App shell ready — extend with your features.' : 'Loading…'}</p>
      </header>
      <main>
        <p>Generated under projects/${slug}</p>
      </main>
    </div>
  )
}
`
}

export function tryDeterministicGreenfieldAppFallback(
  path: string,
  objective: string,
  opts?: { plannedPaths?: string[] }
): { ok: boolean; content: string; errors: string[] } | null {
  if (!isAppEntryFile(path)) return null
  if (opts?.plannedPaths?.length && requiresGreenfieldAppIntegration(opts.plannedPaths)) {
    return null
  }
  const content = buildDeterministicGreenfieldAppShell(objective)
  const validated = validateAppEntryTsxFullContent(path, content)
  if (!validated.ok) {
    return { ok: false, content: validated.content, errors: validated.errors }
  }
  return { ok: true, content: validated.content, errors: [] }
}

export function shouldSkipGenericStrictRetryForAppTsx(errors: string[]): boolean {
  return shouldUseAppTsxStrictRetryInsteadOfGeneric(errors)
}

export function mergeParseFailureErrors(errors: string[]): string {
  return errors
    .filter((e) => e !== SINGLE_FILE_PARSE_FAILED)
    .join('; ')
}
