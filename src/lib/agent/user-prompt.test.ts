import { describe, expect, it } from 'vitest'
import {
  COMPOSER_TASK_PLACEHOLDER,
  isSubstantiveUserPrompt,
  normalizeUserPrompt,
} from '@/lib/agent/user-prompt'

describe('user-prompt', () => {
  it('rejects empty and whitespace', () => {
    expect(isSubstantiveUserPrompt('')).toBe(false)
    expect(isSubstantiveUserPrompt('   \n\t')).toBe(false)
    expect(isSubstantiveUserPrompt(undefined)).toBe(false)
  })

  it('rejects default placeholder text', () => {
    expect(isSubstantiveUserPrompt(COMPOSER_TASK_PLACEHOLDER)).toBe(false)
    expect(isSubstantiveUserPrompt('Describe a change')).toBe(false)
  })

  it('accepts real tasks', () => {
    expect(isSubstantiveUserPrompt('Fix the login button color')).toBe(true)
    expect(normalizeUserPrompt('  hello  ')).toBe('hello')
  })
})
