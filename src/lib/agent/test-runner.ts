import { db } from '@/db/database'
import { runAgentCommandStreaming } from '@/lib/agent/command-runner'

export interface DetectedTestScript {
  command: string
  label: string
}

/** Pick a test command from indexed package.json when possible. */
export async function detectTestCommand(projectId: string): Promise<DetectedTestScript> {
  const pkg = await db.repoFiles
    .where('projectId')
    .equals(projectId)
    .filter((f) => f.path.replace(/\\/g, '/').endsWith('package.json'))
    .first()

  if (pkg?.content) {
    try {
      const json = JSON.parse(pkg.content) as { scripts?: Record<string, string> }
      const scripts = json.scripts ?? {}
      if (scripts.test && !/echo|no test/i.test(scripts.test)) {
        return { command: 'npm test', label: 'npm test' }
      }
      if (scripts['test:unit']) {
        return { command: 'npm run test:unit', label: 'test:unit' }
      }
      const vitest = Object.keys(scripts).find((k) => /vitest/i.test(k))
      if (vitest) {
        return { command: `npm run ${vitest}`, label: vitest }
      }
    } catch {
      /* fall through */
    }
  }

  return { command: 'npx vitest run', label: 'vitest run' }
}

export interface TestRunSummary {
  ok: boolean
  command: string
  output: string
  failureCount: number
  failures: string[]
}

const FAILURE_LINE =
  /(?:FAIL|✗|×|AssertionError|Expected|Test Files\s+\d+\s+failed|Tests\s+\d+\s+failed)/i

export function parseTestFailures(output: string, max = 12): string[] {
  const lines = output.split('\n')
  const failures: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (!FAILURE_LINE.test(line) && !/^\s+at\s+/.test(line)) continue
    const block = lines.slice(i, Math.min(i + 4, lines.length)).join('\n')
    failures.push(block.trim())
    if (failures.length >= max) break
  }
  return failures
}

export async function runProjectTests(
  projectId: string,
  opts?: { command?: string; confirmed?: boolean }
): Promise<TestRunSummary> {
  const detected = await detectTestCommand(projectId)
  const command = opts?.command?.trim() || detected.command

  const result = await runAgentCommandStreaming(
    projectId,
    command,
    { onChunk: () => {} },
    { confirmed: opts?.confirmed ?? true, timeoutMs: 120_000 }
  )

  const output = [result.output, result.error].filter(Boolean).join('\n')
  const failures = parseTestFailures(output)
  const ok = result.ok && failures.length === 0 && !/Test Files\s+\d+\s+failed/i.test(output)

  return {
    ok,
    command,
    output: output.slice(0, 12_000),
    failureCount: failures.length,
    failures,
  }
}
