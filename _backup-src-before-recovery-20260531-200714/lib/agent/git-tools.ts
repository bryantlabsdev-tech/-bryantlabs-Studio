import { runAgentCommand } from '@/lib/agent/command-runner'

export async function gitStatus(projectId: string): Promise<{ ok: boolean; output: string }> {
  const res = await runAgentCommand(projectId, 'git status', { confirmed: true })
  const output = [res.output, res.error].filter(Boolean).join('\n').trim()
  return { ok: res.ok, output: output || 'git status produced no output' }
}

export async function gitDiff(
  projectId: string,
  opts?: { staged?: boolean; path?: string }
): Promise<{ ok: boolean; output: string }> {
  let command = opts?.staged ? 'git diff --staged' : 'git diff'
  if (opts?.path?.trim()) {
    command += ` -- ${opts.path.trim().replace(/"/g, '')}`
  }
  const res = await runAgentCommand(projectId, command, { confirmed: true })
  const output = [res.output, res.error].filter(Boolean).join('\n').trim()
  return {
    ok: res.ok,
    output: output || '(no diff)',
  }
}
