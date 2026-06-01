import type { AgentPatch } from '@/types/agent'
import {
  runAgentCommand,
  commandTimeoutFromBudget,
  type CommandRunResult,
} from '@/lib/agent/command-runner'
import { getActiveAgentExecutionBudget } from '@/store/usePerformanceStore'
import { formatVerificationProgressLabel } from '@/lib/agent/focused-verification'

export const NPM_INSTALL_SKIPPED_SCAFFOLD_LOG =
  'npmInstallSkipped=true reason=scaffold_already_installed'

export interface GreenfieldBuildStep {
  command: string
  ok: boolean
  output: string
  skipped?: boolean
}

export interface GreenfieldBuildPipelineResult {
  ok: boolean
  steps: GreenfieldBuildStep[]
  failedCommand?: string
  npmInstallSkipped?: boolean
}

/** Mandatory verification commands for greenfield runs (user app, not BLAI repo). */
export function buildGreenfieldMandatoryCommands(
  patches: AgentPatch[],
  opts?: { skipNpmInstall?: boolean }
): string[] {
  const hasTs = patches.some((p) => /\.(ts|tsx)$/.test(p.path))
  const cmds: string[] = []
  if (!opts?.skipNpmInstall) cmds.push('npm install')
  // Use project-reference build mode so checks match `npm run build` semantics.
  if (hasTs) cmds.push('npx tsc --noEmit --pretty false')
  cmds.push('npm run build')
  return cmds
}

export function formatGreenfieldBuildPipelineLog(result: GreenfieldBuildPipelineResult): string {
  const passed = result.steps.filter((s) => s.ok).length
  return (
    `greenfieldBuildPipeline=${result.ok ? 'passed' : 'failed'} ` +
    `steps=${result.steps.length} passed=${passed}` +
    (result.npmInstallSkipped ? ' npmInstallSkipped=true' : '') +
    (result.failedCommand ? ` failedCommand=${result.failedCommand}` : '')
  )
}

/**
 * Generate → apply → install → tsc → build (mandatory for greenfield success).
 */
export async function runGreenfieldBuildPipeline(opts: {
  projectId: string
  patches: AgentPatch[]
  /** Run commands in child project cwd (projects/<slug> under BLAI). */
  commandCwd?: string
  /** When scaffold already ran npm install successfully. */
  skipNpmInstallIfScaffoldInstalled?: boolean
  onTerminal?: (line: string) => void
  onStatus?: (line: string) => void
  confirmed?: boolean
}): Promise<GreenfieldBuildPipelineResult> {
  const budget = getActiveAgentExecutionBudget()
  const skipNpm = opts.skipNpmInstallIfScaffoldInstalled === true
  const commands = buildGreenfieldMandatoryCommands(opts.patches, { skipNpmInstall: skipNpm })
  const steps: GreenfieldBuildStep[] = []

  if (skipNpm) {
    opts.onStatus?.(NPM_INSTALL_SKIPPED_SCAFFOLD_LOG)
    steps.push({ command: 'npm install', ok: true, output: '', skipped: true })
  }

  for (const command of commands) {
    opts.onStatus?.(formatVerificationProgressLabel(command))
    opts.onTerminal?.(`$ ${command}`)
    const res: CommandRunResult = await runAgentCommand(opts.projectId, command, {
      confirmed: opts.confirmed ?? true,
      timeoutMs: commandTimeoutFromBudget(command, budget),
      cwd: opts.commandCwd,
    })
    const output = [res.output, res.error].filter(Boolean).join('\n')
    steps.push({ command, ok: res.ok, output })
    if (res.output) opts.onTerminal?.(res.output.slice(-400))
    if (!res.ok) {
      return {
        ok: false,
        steps,
        failedCommand: command,
        npmInstallSkipped: skipNpm,
      }
    }
  }

  return { ok: true, steps, npmInstallSkipped: skipNpm }
}
