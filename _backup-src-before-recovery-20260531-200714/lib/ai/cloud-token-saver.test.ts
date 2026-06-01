import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import type { ChatCompletionMessage } from '@/lib/ai/types'
import {
  buildMicroEditPlan,
  capRepoFilesInContent,
  detectMicroEditTask,
  extractLikelyTargetFiles,
  prepareCloudRequest,
  sanitizeMessageContentForCloud,
  summarizeErrorLogs,
} from '@/lib/ai/cloud-token-saver'

describe('cloud-token-saver', () => {
  it('detects small CSS edit as micro-edit', () => {
    const task = 'Change the button background color in src/styles/App.css'
    const routing = detectMicroEditTask(task)
    expect(routing.isMicroEdit).toBe(true)
    expect(routing.targetFiles.some((p) => p.endsWith('.css'))).toBe(true)
    expect(routing.skipBroadPlanning).toBe(true)
  })

  it('detects App.tsx scoped edit', () => {
    const task = 'Only edit src/App.tsx - update the title text'
    const routing = detectMicroEditTask(task)
    expect(extractLikelyTargetFiles(task)).toContain('src/App.tsx')
    expect(routing.isMicroEdit).toBe(true)
    expect(routing.targetFiles).toContain('src/App.tsx')
  })

  it('buildMicroEditPlan targets App.tsx', () => {
    const plan = buildMicroEditPlan('fix title in src/App.tsx', ['src/App.tsx'])
    expect(plan.filesLikelyChanged.map((f) => f.path)).toContain('src/App.tsx')
    expect(plan.steps.length).toBeGreaterThanOrEqual(2)
  })

  it('summarizes retry errors instead of full logs', () => {
    const raw = `STREAM LOG
line1
line2
line3
Error: Something failed
at foo (bar.ts:10:5)
at baz (bar.ts:12:1)
${'x'.repeat(2000)}`
    const summary = summarizeErrorLogs(raw, 800)
    expect(summary).not.toContain('STREAM LOG')
    expect(summary).toContain('Something failed')
    expect(summary.length).toBeLessThanOrEqual(820)
  })

  it('never includes telemetry in sanitized provider prompt', () => {
    const content = `Task: fix css
Run telemetry (fast tier, qwen): parse_ok=3 parse_fail=1
[DEBUG] internal trace
Do the edit.`
    const out = sanitizeMessageContentForCloud(content)
    expect(out).not.toMatch(/Run telemetry/i)
    expect(out).not.toMatch(/\[DEBUG\]/i)
    expect(out).toContain('fix css')
  })

  it('prepareCloudRequest caps repo files for micro CSS edit', () => {
    const messages: ChatCompletionMessage[] = [
      {
        role: 'system',
        content: `### src/styles/App.css
.foo { color: red }
### src/App.tsx
export default function App() {}
### src/main.tsx
import App`,
      },
      {
        role: 'user',
        content: 'Change button color in src/styles/App.css only',
      },
    ]
    const result = prepareCloudRequest(
      DEFAULT_SETTINGS,
      messages,
      'gemini',
      'gemini-2.5-flash',
      {
        task: 'Change button color in src/styles/App.css only',
        maxRepoFiles: 1,
      }
    )
    expect(result.estimate.filesIncluded.some((p) => p.includes('.css'))).toBe(true)
    expect(result.messages[0].content).toMatch(/token saver cap|App\.css/i)
  })

  it('retry mode summarizes conversation tool output', () => {
    const messages: ChatCompletionMessage[] = [
      { role: 'system', content: 'rules' },
      {
        role: 'user',
        content: `Goal: fix
Conversation:
[read_file result]
${'log line\n'.repeat(400)}
Error: TypeError: x is not a function`,
      },
    ]
    const result = prepareCloudRequest(
      DEFAULT_SETTINGS,
      messages,
      'anthropic',
      'claude-sonnet-4',
      { task: 'fix src/App.tsx', isRetry: true, targetFiles: ['src/App.tsx'] }
    )
    expect(result.messages[1].content).toContain('Retry target file')
    expect(result.messages[1].content.length).toBeLessThan(messages[1].content.length)
  })

  it('extractLikelyTargetFiles finds paths in task', () => {
    expect(extractLikelyTargetFiles('edit src/components/Header.tsx')).toEqual([
      'src/components/Header.tsx',
    ])
  })

  it('capRepoFilesInContent keeps at most N file sections', () => {
    const content = `### a.css
1
### b.tsx
2
### c.tsx
3`
    const capped = capRepoFilesInContent(content, 2)
    expect(capped).toMatch(/token saver cap/)
  })

  it('is enabled by default', () => {
    const result = prepareCloudRequest(
      { ...DEFAULT_SETTINGS },
      [{ role: 'user', content: 'hi' }],
      'groq',
      'llama',
      { task: 'hi' }
    )
    expect(result.estimate.maxTokens).toBeGreaterThan(0)
  })
})
