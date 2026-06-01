import type { DevServerLogEntry } from '@/types/electron'

export type TerminalBuildState =
  | 'idle'
  | 'installing'
  | 'building'
  | 'success'
  | 'failed'
  | 'runtime-error'

export interface TerminalIntelligence {
  buildState: TerminalBuildState
  label: string
  detail?: string
  recentCommand?: string
  errorCount: number
  warningCount: number
}

const INSTALL_RE = /npm (i|install|ci)|pnpm install|yarn install|added \d+ packages/i
const BUILD_OK_RE =
  /ready in \d|compiled successfully|build succeeded|✓ built|Local:\s*http/i
const BUILD_FAIL_RE =
  /failed to compile|build failed|✘ \[ERROR\]|error TS\d+|Module not found|Cannot find module/i
const RUNTIME_RE = /runtime error|hydration|uncaught|HMR update failed/i
const CMD_RE = /^(?:>|$)\s*(npm|pnpm|yarn|npx|node)\s+.+$/i

export function parseTerminalIntelligence(
  logs: DevServerLogEntry[],
  terminalTail?: string
): TerminalIntelligence {
  const lines = [
    ...logs.slice(-80).map((l) => l.line),
    ...(terminalTail ? terminalTail.split('\n').slice(-20) : []),
  ]

  let buildState: TerminalBuildState = 'idle'
  let label = 'Terminal idle'
  let detail: string | undefined
  let recentCommand: string | undefined
  let errorCount = 0
  let warningCount = 0

  for (const raw of lines) {
    const text = raw.trim()
    if (!text) continue
    if (CMD_RE.test(text) || /^\$\s/.test(text)) {
      recentCommand = text.replace(/^\$\s*/, '').slice(0, 60)
    }
    if (/warning/i.test(text) && !/error/i.test(text)) warningCount++
    if (BUILD_FAIL_RE.test(text) || (/error/i.test(text) && !/0 errors/i.test(text))) {
      errorCount++
      buildState = 'failed'
      label = 'Build failed'
      detail = text.length > 72 ? `${text.slice(0, 72)}…` : text
    }
    if (RUNTIME_RE.test(text)) {
      buildState = 'runtime-error'
      label = 'Runtime issue'
      detail = text.length > 72 ? `${text.slice(0, 72)}…` : text
    }
    if (INSTALL_RE.test(text) && buildState !== 'failed') {
      buildState = 'installing'
      label = 'Installing dependencies'
    }
    if (/watching|compiling|building/i.test(text) && buildState === 'idle') {
      buildState = 'building'
      label = 'Building…'
    }
    if (BUILD_OK_RE.test(text)) {
      buildState = 'success'
      label = 'Build passing'
      detail = undefined
      errorCount = Math.min(errorCount, 1)
    }
  }

  if (buildState === 'idle' && errorCount > 0) {
    buildState = 'failed'
    label = 'Errors detected'
  }

  return {
    buildState,
    label,
    detail,
    recentCommand,
    errorCount,
    warningCount,
  }
}
