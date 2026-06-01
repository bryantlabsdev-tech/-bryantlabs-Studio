import { evaluateCommand } from '@/lib/agent/safe-command-policy'
import type { AgentExecutionBudget } from '@/lib/agent/agent-execution-budget'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { requireElectronDesktop } from '@/lib/local-runtime'
import { friendlyToolError } from '@/lib/system-tools'

const COMMAND_TIMEOUT_MS = 90_000

/** Shell timeout for a command, with longer caps for slow npm steps. */
export function resolveCommandTimeoutMs(
  command: string,
  budgetMs: number = COMMAND_TIMEOUT_MS
): number {
  if (/npm\s+install/i.test(command)) return Math.max(budgetMs, 4 * 60 * 1000)
  if (/npm\s+run\s+build/i.test(command)) return Math.max(budgetMs, 3 * 60 * 1000)
  if (/npm\s+run\s+dev/i.test(command)) return Math.max(budgetMs, 2.5 * 60 * 1000)
  if (/tsc\b/i.test(command)) return Math.max(budgetMs, 2 * 60 * 1000)
  return budgetMs
}

export function commandTimeoutFromBudget(
  command: string,
  budget: Pick<AgentExecutionBudget, 'commandTimeoutMs'>
): number {
  return resolveCommandTimeoutMs(command, budget.commandTimeoutMs)
}

export interface CommandRunResult {
  ok: boolean
  command: string
  output: string
  error?: string
  requiresConfirmation?: boolean
}

/** Run a command via Electron login shell (zsh -lc), same PATH as Cursor terminal. */
export async function runAgentCommand(
  projectId: string,
  command: string,
  options?: { confirmed?: boolean; timeoutMs?: number; cwd?: string }
): Promise<CommandRunResult> {
  const policy = evaluateCommand(command)
  if (policy.tier === 'blocked') {
    return { ok: false, command, output: '', error: policy.reason ?? 'Command blocked' }
  }
  if (policy.tier === 'needs_confirm' && !options?.confirmed) {
    return {
      ok: false,
      command,
      output: '',
      requiresConfirmation: true,
      error: policy.reason ?? 'Confirmation required',
    }
  }

  if (!isElectronDesktop()) {
    try {
      requireElectronDesktop('Terminal commands')
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Desktop app required'
      return { ok: false, command, output: '', error: msg }
    }
  }

  const api = getElectronAPI()
  if (!api?.runShellCommand) {
    return {
      ok: false,
      command,
      output: '',
      error: 'Shell command API unavailable — restart BryantLabs Agent',
    }
  }

  const res = await api.runShellCommand(projectId, command, {
    timeoutMs: options?.timeoutMs ?? COMMAND_TIMEOUT_MS,
    cwd: options?.cwd,
  })

  const output = res.output ?? ''
  const failed =
    res.ok === false ||
    (/error|failed|✘|ENOENT|command not found/i.test(output) && !/0 errors/i.test(output))

  return {
    ok: !failed && res.ok,
    command: res.command ?? command,
    output,
    error: failed
      ? friendlyToolError(res.error ?? 'Command reported errors in output')
      : res.error
        ? friendlyToolError(res.error)
        : undefined,
  }
}

/**
 * Stream shell stdout/stderr line-by-line while the command runs.
 * Resolves when the process exits (still awaits completion for tool-loop ordering).
 */
export async function runAgentCommandStreaming(
  projectId: string,
  command: string,
  handlers: { onChunk: (text: string) => void },
  options?: { confirmed?: boolean; timeoutMs?: number; cwd?: string }
): Promise<CommandRunResult> {
  const policy = evaluateCommand(command)
  if (policy.tier === 'blocked') {
    return { ok: false, command, output: '', error: policy.reason ?? 'Command blocked' }
  }
  if (policy.tier === 'needs_confirm' && !options?.confirmed) {
    return {
      ok: false,
      command,
      output: '',
      requiresConfirmation: true,
      error: policy.reason ?? 'Confirmation required',
    }
  }

  if (!isElectronDesktop()) {
    return runAgentCommand(projectId, command, options)
  }

  const api = getElectronAPI()
  if (!api?.runShellCommandStream || !api.onAgentShellChunk || !api.onAgentShellDone) {
    return runAgentCommand(projectId, command, options)
  }

  const start = await api.runShellCommandStream(projectId, command, {
    timeoutMs: options?.timeoutMs ?? COMMAND_TIMEOUT_MS,
  })

  if (!start.ok || !start.streamId) {
    return {
      ok: false,
      command,
      output: '',
      error: start.error ?? 'Could not start command stream',
    }
  }

  const streamId = start.streamId

  return new Promise((resolve) => {
    let output = ''
    let settled = false

    const finish = (payload: {
      ok: boolean
      output?: string
      error?: string
      command?: string
    }) => {
      if (settled) return
      settled = true
      unsubChunk()
      unsubDone()
      const out = payload.output ?? output
      const failed =
        !payload.ok ||
        (/error|failed|✘|ENOENT|command not found/i.test(out) && !/0 errors/i.test(out))
      resolve({
        ok: !failed && payload.ok,
        command: payload.command ?? command,
        output: out.slice(-8000),
        error: failed
          ? friendlyToolError(payload.error ?? 'Command reported errors in output')
          : payload.error
            ? friendlyToolError(payload.error)
            : undefined,
      })
    }

    const unsubChunk = api.onAgentShellChunk!((payload) => {
      if (payload.streamId !== streamId) return
      output += payload.text
      handlers.onChunk(payload.text)
    })

    const unsubDone = api.onAgentShellDone!((payload) => {
      if (payload.streamId !== streamId) return
      finish({
        ok: payload.ok,
        output: payload.output ?? output,
        error: payload.error,
        command: payload.command,
      })
    })
  })
}

export function suggestVerificationCommands(hasTs: boolean): string[] {
  const cmds = ['git status']
  if (hasTs) cmds.push('npx tsc --noEmit --pretty false')
  cmds.push('npm run build')
  return cmds
}
