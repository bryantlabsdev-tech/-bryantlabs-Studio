import { describe, expect, it } from 'vitest'
import { EditRetryTracker } from '@/lib/agent/edit-recovery'

describe('EditRetryTracker CSS find-only loop guard', () => {
  it('forces fullContent after 3 find-without-replace failures', () => {
    const tracker = new EditRetryTracker()
    const path = 'src/index.css'
    expect(tracker.recordCssFindWithoutReplaceFailure(path)).toBe(1)
    expect(tracker.shouldForceCssFullContentAfterFindOnly(path)).toBe(false)
    tracker.recordCssFindWithoutReplaceFailure(path)
    expect(tracker.shouldForceCssFullContentAfterFindOnly(path)).toBe(false)
    tracker.recordCssFindWithoutReplaceFailure(path)
    expect(tracker.shouldForceCssFullContentAfterFindOnly(path)).toBe(true)
    tracker.resetFile(path)
    expect(tracker.shouldForceCssFullContentAfterFindOnly(path)).toBe(false)
  })
})
