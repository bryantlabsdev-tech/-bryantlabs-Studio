import { describe, it, expect } from 'vitest'
import { isBlaiIdeWorkspace } from '@/lib/agent/agent-run-preflight'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { isGreenfieldAppTask } from '@/lib/agent/user-prompt'

describe('agent-run-preflight', () => {
  it('detects BLAI IDE workspace paths', () => {
    expect(isBlaiIdeWorkspace('/Users/me/Desktop/APPS/BLAI')).toBe(true)
    expect(isBlaiIdeWorkspace('/Users/me/projects/my-calculator')).toBe(false)
  })
})

describe('isGreenfieldAppTask', () => {
  it('matches app creation prompts', () => {
    expect(isGreenfieldAppTask('Build a calculator app with keypad')).toBe(true)
    expect(isGreenfieldAppTask('Fix import in App.tsx')).toBe(false)
  })
})

describe('isGreenfieldCreatePrompt', () => {
  it('matches from-scratch and production-ready app prompts', () => {
    expect(
      isGreenfieldCreatePrompt(
        'Build a production-ready mobile-first Gas Tracker app from scratch'
      )
    ).toBe(true)
    expect(isGreenfieldCreatePrompt('Create an app from scratch')).toBe(true)
    expect(isGreenfieldCreatePrompt('Improve the existing navbar')).toBe(false)
    expect(
      isGreenfieldCreatePrompt(
        'Build a simple Expense Tracker MVP with add expense, delete expense, total spent, localStorage, and dark mode.'
      )
    ).toBe(true)
  })
})
