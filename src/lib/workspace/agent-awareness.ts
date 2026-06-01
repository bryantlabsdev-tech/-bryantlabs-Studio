import type { AgentPatch } from '@/types/agent'
import type { ComposerPhase } from '@/types/composer'
import type { TerminalDiagnostic } from '@/types/workspace'
import type { TerminalIntelligence } from '@/lib/workspace/terminal-intelligence'

function composerIsWorking(phase: ComposerPhase, flags: {
  isStreaming: boolean
  pendingVerification: boolean
  pendingPatchGeneration: boolean
}): boolean {
  if (flags.pendingPatchGeneration || flags.pendingVerification || flags.isStreaming) return true
  return phase === 'running' || phase === 'verifying'
}

export type AgentPresence =
  | 'idle'
  | 'reading'
  | 'editing'
  | 'verifying'
  | 'reviewing'
  | 'waiting'

export type AwarenessChipTone = 'neutral' | 'success' | 'warning' | 'accent' | 'error'

export interface AwarenessChip {
  id: string
  label: string
  tone: AwarenessChipTone
}

export type AwarenessAction =
  | 'fix_error'
  | 'restart_preview'
  | 'review_patches'
  | 'open_problems'
  | 'focus_preview'

export interface AwarenessSuggestion {
  id: string
  label: string
  action: AwarenessAction
  priority: number
}

export interface AwarenessSnapshot {
  presence: AgentPresence
  presenceLabel: string
  chips: AwarenessChip[]
  suggestions: AwarenessSuggestion[]
  terminalLabel: string
  terminalTone: AwarenessChipTone
  watchingFile: string | null
  changedFileCount: number
  previewOnline: boolean
  previewWarming: boolean
}

const FRONTEND_RE = /\.(tsx?|jsx?|vue|svelte|css|scss|html)$/i

export function isFrontendPath(path: string): boolean {
  return FRONTEND_RE.test(path)
}

export function presenceLabel(p: AgentPresence): string {
  switch (p) {
    case 'idle':
      return 'Idle'
    case 'reading':
      return 'Reading files'
    case 'editing':
      return 'Editing'
    case 'verifying':
      return 'Verifying'
    case 'reviewing':
      return 'Reviewing'
    case 'waiting':
      return 'Waiting'
  }
}

function derivePresence(
  composer: {
    phase: ComposerPhase
    isStreaming: boolean
    pendingVerification: boolean
    pendingPatchGeneration: boolean
    timeline: { id: string; status: string }[]
    fileActivities: { status: string }[]
  },
  patchCount: number
): AgentPresence {
  if (composer.phase === 'review' && patchCount > 0) return 'reviewing'
  if (composer.phase === 'verifying' || composer.pendingVerification) return 'verifying'
  if (composer.phase === 'applying') return 'editing'
  if (composerIsWorking(composer.phase, composer)) {
    const running = composer.timeline.find((s) => s.status === 'running')
    if (running?.id === 'reading' || running?.id === 'imports') return 'reading'
    if (composer.fileActivities.some((a) => a.status === 'editing')) return 'editing'
    return 'editing'
  }
  if (composer.phase === 'done') return 'waiting'
  if (patchCount > 0 && composer.phase === 'idle') return 'waiting'
  return 'idle'
}

export function deriveAwareness(input: {
  activeFile: string | null
  cursorLine?: number
  hasSelection: boolean
  previewReachable: boolean
  previewWarming: boolean
  previewRefreshing: boolean
  devServerStatus: string
  diagnostics: TerminalDiagnostic[]
  recentEdits: { path: string; ts: number }[]
  patches: AgentPatch[]
  composer: {
    phase: ComposerPhase
    isStreaming: boolean
    pendingVerification: boolean
    pendingPatchGeneration: boolean
    timeline: { id: string; status: string }[]
    fileActivities: { status: string }[]
    rejectedPatchIds: string[]
  }
  terminal: TerminalIntelligence
  lastFixedAt?: number
}): AwarenessSnapshot {
  const {
    activeFile,
    cursorLine,
    hasSelection,
    previewReachable,
    previewWarming,
    previewRefreshing,
    diagnostics,
    recentEdits,
    patches,
    composer,
    terminal,
    lastFixedAt,
  } = input

  const presence = derivePresence(composer, patches.length)
  const chips: AwarenessChip[] = []

  if (activeFile) {
    const name = activeFile.split('/').pop() ?? activeFile
    const cursorHint = cursorLine ? ` · L${cursorLine}` : ''
    chips.push({
      id: 'watching',
      label: hasSelection ? `Watching ${name} (selection)` : `Watching ${name}${cursorHint}`,
      tone: 'accent',
    })
  }

  if (previewRefreshing) {
    chips.push({ id: 'preview-refresh', label: 'Refreshing preview…', tone: 'accent' })
  } else if (previewWarming) {
    chips.push({ id: 'preview-warm', label: 'Preview warming up', tone: 'warning' })
  } else if (previewReachable) {
    chips.push({ id: 'preview-on', label: 'Preview online', tone: 'success' })
  } else {
    chips.push({ id: 'preview-off', label: 'Preview offline', tone: 'warning' })
  }

  const recentWindow = Date.now() - 5 * 60_000
  const changedRecent = recentEdits.filter((e) => e.ts >= recentWindow)
  const changedFileCount = changedRecent.length
  if (changedFileCount > 0) {
    chips.push({
      id: 'changed',
      label: changedFileCount === 1 ? '1 file changed' : `${changedFileCount} files changed`,
      tone: 'neutral',
    })
  }

  const errCount = diagnostics.filter((d) => d.severity === 'error').length
  if (errCount > 0) {
    chips.push({
      id: 'errors',
      label: errCount === 1 ? '1 error' : `${errCount} errors`,
      tone: 'error',
    })
  } else if (terminal.buildState === 'success') {
    chips.push({ id: 'build-ok', label: 'Build passing', tone: 'success' })
  }

  if (lastFixedAt && Date.now() - lastFixedAt < 90_000) {
    chips.push({ id: 'fixed', label: 'Last error fixed', tone: 'success' })
  }

  if (terminal.recentCommand) {
    const cmd = terminal.recentCommand.length > 28
      ? `${terminal.recentCommand.slice(0, 28)}…`
      : terminal.recentCommand
    chips.push({ id: 'cmd', label: cmd, tone: 'neutral' })
  }

  const suggestions: AwarenessSuggestion[] = []
  const latestError = diagnostics.filter((d) => d.severity === 'error').slice(-1)[0]
  const missingImport = diagnostics.some((d) =>
    /cannot find module|module not found/i.test(d.raw)
  )
  const repeatedErrors =
    diagnostics.filter((d) => d.severity === 'error').length >= 3 &&
    new Set(diagnostics.map((d) => d.message.slice(0, 40))).size <= 2

  if (latestError) {
    suggestions.push({
      id: 'fix-error',
      label: 'Fix latest error',
      action: 'fix_error',
      priority: 100,
    })
  }
  if (missingImport) {
    suggestions.push({
      id: 'import',
      label: 'Import missing dependency',
      action: 'fix_error',
      priority: 90,
    })
  }
  if (!previewReachable && !previewWarming) {
    suggestions.push({
      id: 'restart-preview',
      label: 'Restart preview',
      action: 'restart_preview',
      priority: 80,
    })
  }
  if (patches.length > 0 && (presence === 'reviewing' || composer.phase === 'review')) {
    suggestions.push({
      id: 'review',
      label: 'Review generated patch',
      action: 'review_patches',
      priority: 70,
    })
  }
  if (errCount > 0) {
    suggestions.push({
      id: 'problems',
      label: 'Open problems',
      action: 'open_problems',
      priority: 60,
    })
  }
  if (repeatedErrors) {
    suggestions.push({
      id: 'retry-hint',
      label: 'Repeated failures — review diff',
      action: 'review_patches',
      priority: 85,
    })
  }

  suggestions.sort((a, b) => b.priority - a.priority)

  const terminalTone: AwarenessChipTone =
    terminal.buildState === 'success'
      ? 'success'
      : terminal.buildState === 'failed' || terminal.buildState === 'runtime-error'
        ? 'error'
        : terminal.buildState === 'installing' || terminal.buildState === 'building'
          ? 'accent'
          : 'neutral'

  return {
    presence,
    presenceLabel: presenceLabel(presence),
    chips: chips.slice(0, 8),
    suggestions: suggestions.slice(0, 4),
    terminalLabel: terminal.label,
    terminalTone,
    watchingFile: activeFile,
    changedFileCount,
    previewOnline: previewReachable,
    previewWarming,
  }
}
