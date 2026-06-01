import { describe, expect, it } from 'vitest'
import {
  hashFileContent,
  ToolLoopProgressionTracker,
} from '@/lib/agent/tool-loop/tool-loop-progression'

describe('ToolLoopProgressionTracker', () => {
  it('expected flow: create → read → edit → verify', () => {
    const tracker = new ToolLoopProgressionTracker(['src/components/NumberButton.tsx'])
    const path = 'src/components/NumberButton.tsx'
    const content = 'export default function NumberButton() { return null }\n'
    const hash = hashFileContent(content)

    expect(tracker.checkBeforeTool('read_file', { path }).ok).toBe(true)

    tracker.recordAfterTool('read_file', { path }, {
      ok: true,
      contentHash: hash,
      readContent: content,
    })
    expect(tracker.getLastReadContent(path)).toBe(content)
    expect(tracker.getNextExpectedAction(path)).toMatch(/edit_file/)

    expect(tracker.checkBeforeTool('read_file', { path }).ok).toBe(false)

    tracker.recordAfterTool('edit_file', { path }, { ok: true })
    expect(tracker.checkBeforeTool('read_file', { path }).ok).toBe(true)

    tracker.recordAfterTool(
      'run_terminal',
      { command: 'npm run build' },
      { ok: true, command: 'npm run build' }
    )
    expect(tracker.getDiagnostics().nextExpectedAction).toMatch(/done|fix/)
  })

  it('fails stagnation: repeated read_file without edit (3 successful reads)', () => {
    const tracker = new ToolLoopProgressionTracker(['src/components/NumberButton.tsx'])
    const path = 'src/components/NumberButton.tsx'
    const hash = hashFileContent('same content')

    for (let i = 0; i < 3; i++) {
      tracker.recordAfterTool('read_file', { path }, { ok: true, contentHash: hash })
    }

    expect(tracker.stalled).toBe(true)
    expect(tracker.stallReason).toMatch(/Repeated read_file/)
  })

  it('tracks blocked read count per path', () => {
    const tracker = new ToolLoopProgressionTracker()
    const path = 'src/components/NumberButton.tsx'
    tracker.recordAfterTool('read_file', { path }, {
      ok: true,
      contentHash: hashFileContent('x'),
    })

    expect(tracker.getBlockedReadCount(path)).toBe(0)
    expect(tracker.recordBlockedReadAttempt(path)).toBe(1)
    expect(tracker.recordBlockedReadAttempt(path)).toBe(2)
    tracker.recordAfterTool('edit_file', { path }, { ok: true })
    expect(tracker.getBlockedReadCount(path)).toBe(0)
  })

  it('allows re-read after content hash would change (after edit)', () => {
    const tracker = new ToolLoopProgressionTracker()
    const path = 'src/App.tsx'
    tracker.recordAfterTool('read_file', { path }, {
      ok: true,
      contentHash: hashFileContent('v1'),
    })
    tracker.recordAfterTool('edit_file', { path }, { ok: true })
    expect(tracker.checkBeforeTool('read_file', { path }).ok).toBe(true)
  })

  it('setEnforcedEditPath aligns diagnostics current file', () => {
    const tracker = new ToolLoopProgressionTracker()
    tracker.recordAfterTool('read_file', { path: 'src/components/NumberButton.tsx' }, {
      ok: true,
      contentHash: hashFileContent('x'),
    })
    tracker.setEnforcedEditPath('src/App.tsx')
    expect(tracker.getDiagnostics().currentFile).toBe('src/App.tsx')
    expect(tracker.getEnforcedEditPath()).toBe('src/App.tsx')
  })
})
