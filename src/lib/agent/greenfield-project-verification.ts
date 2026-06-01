import type { AgentPatch } from '@/types/agent'
import {
  runGreenfieldBuildPipeline,
  type GreenfieldBuildPipelineResult,
} from '@/lib/agent/greenfield-build-pipeline'

export type GreenfieldProjectVerificationResult = GreenfieldBuildPipelineResult

/** Run mandatory tsc + build in the generated project cwd. */
export async function runGreenfieldProjectVerification(opts: {
  projectId: string
  patches: AgentPatch[]
  commandCwd?: string | null
  skipNpmInstall?: boolean
  confirmed?: boolean
  onTerminal?: (line: string) => void
  onStatus?: (line: string) => void
}): Promise<GreenfieldProjectVerificationResult> {
  return runGreenfieldBuildPipeline({
    projectId: opts.projectId,
    patches: opts.patches,
    commandCwd: opts.commandCwd ?? undefined,
    skipNpmInstallIfScaffoldInstalled: opts.skipNpmInstall === true,
    confirmed: opts.confirmed ?? true,
    onTerminal: opts.onTerminal,
    onStatus: opts.onStatus,
  })
}

export function formatGreenfieldProjectVerificationLog(
  result: GreenfieldProjectVerificationResult
): string {
  return `greenfieldProjectVerification=${result.ok ? 'passed' : 'failed'}${
    result.failedCommand ? ` failedCommand=${result.failedCommand}` : ''
  }`
}
