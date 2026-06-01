import type { AgentRunSummary } from '@/types/agent-run'

const OVERALL_LABEL: Record<AgentRunSummary['overallStatus'], string> = {
  success: 'Success',
  failed: 'Failed',
  needs_ui_fix: 'Needs UI Fix',
  needs_user_help: 'Needs user help',
  still_running: 'Still running',
}

/** Plain-text run summary for clipboard / screenshots companion. */
export function formatAgentRunSummaryAsText(summary: AgentRunSummary): string {
  const lines: string[] = []
  lines.push('BLAI Run Summary')
  lines.push('='.repeat(40))
  lines.push('')
  lines.push(`Overall status: ${OVERALL_LABEL[summary.overallStatus]}`)
  lines.push('')
  lines.push('Target project')
  lines.push(`  Path: ${summary.target.projectPath ?? 'Not linked'}`)
  lines.push(`  Provider: ${summary.target.provider ?? '—'}`)
  lines.push(`  Model: ${summary.target.model ?? '—'}`)
  lines.push(`  Budget: ${summary.target.runBudget}`)
  lines.push('')
  lines.push('Files created')
  if (summary.filesCreated.length) {
    for (const p of summary.filesCreated) lines.push(`  - ${p}`)
  } else lines.push('  (none)')
  lines.push('')
  lines.push('Files modified')
  if (summary.filesModified.length) {
    for (const p of summary.filesModified) lines.push(`  - ${p}`)
  } else lines.push('  (none)')
  lines.push('')
  lines.push('Files with errors')
  if (summary.filesWithErrors.length) {
    for (const p of summary.filesWithErrors) lines.push(`  - ${p}`)
  } else lines.push('  (none)')
  lines.push('')
  lines.push('Commands executed')
  if (summary.commandsExecuted.length) {
    for (const c of summary.commandsExecuted) lines.push(`  - ${c}`)
  } else lines.push('  (none)')
  lines.push('')
  lines.push('Build status')
  lines.push(`  ${summary.buildStatus.label}${summary.buildStatus.finalCommand ? ` — ${summary.buildStatus.finalCommand}` : ''}`)
  lines.push('')
  lines.push('Errors remaining')
  if (summary.errorsRemaining.length) {
    for (const err of summary.errorsRemaining) {
      const loc = err.file
        ? `${err.file}${err.line != null ? `:${err.line}` : ''}${err.column != null ? `:${err.column}` : ''}`
        : ''
      lines.push(`  ${loc ? `${loc} — ` : ''}${err.message}`)
    }
  } else lines.push('  (none)')
  lines.push('')
  lines.push('What BLAI did')
  for (const item of summary.whatBlaiDid) lines.push(`  - ${item}`)
  lines.push('')
  lines.push('Next recommended action')
  lines.push(`  ${summary.nextRecommendedAction}`)
  return lines.join('\n')
}
