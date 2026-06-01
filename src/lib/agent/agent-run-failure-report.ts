import type { AgentRun } from '@/types/agent-run'
import { useDesktopStore } from '@/store/useDesktopStore'
import { providerOverrideBadgeLabel } from '@/lib/ai/provider-override'

export function buildAgentRunFailureReport(run: AgentRun): string {
  const repoPath = useDesktopStore.getState().repoPath ?? '(not linked)'
  const provider = providerOverrideBadgeLabel(
    run.selectedProviderOverride,
    run.resolvedProvider,
    run.resolvedModel
  )
  const files =
    [...new Set(run.patches.map((p) => p.path).filter(Boolean))].slice(0, 12).join(', ') ||
    '(none)'
  const lastCmd =
    run.commandsRun.length > 0 ? run.commandsRun[run.commandsRun.length - 1] : '(none)'
  const errDiag = run.lastDiagnostics.find((d) => d.severity === 'error')
  const buildErr =
    errDiag?.message ??
    run.error ??
    run.streamLog
      .slice()
      .reverse()
      .find((e) => e.type === 'retry' || e.type === 'terminal')
      ?.message ??
    'Unknown error'

  const lines = [
    '--- Run diagnostics ---',
    `Project folder: ${repoPath}`,
    `Provider: ${provider}`,
    `Files edited: ${files}`,
    `Last command: ${lastCmd}`,
    `Error: ${buildErr.slice(0, 500)}`,
    '',
    'Suggested next steps:',
    '• Fix the build error in the listed file(s), then send a follow-up',
    '• Rescan index if files were added outside BLAI',
    '• Switch to Local Ollama if cloud provider failed',
    '• Use Standard or Extended run budget for more repair attempts',
  ]

  return lines.join('\n')
}
