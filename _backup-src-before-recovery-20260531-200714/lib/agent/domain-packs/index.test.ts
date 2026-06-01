import { describe, expect, it } from 'vitest'
import { detectAppIntent } from '@/lib/agent/app-intent'
import { detectDomainPack, getPackForIntent } from '@/lib/agent/domain-packs'

describe('domain pack detection', () => {
  it('detectDomainPack is disabled — returns null', () => {
    expect(detectDomainPack('Build a calculator app with keypad')).toBeNull()
    expect(detectDomainPack('Create a simple counter app from scratch')).toBeNull()
  })

  it('getPackForIntent always returns generic pack', () => {
    const pack = getPackForIntent('generic_react_app')
    expect(pack?.id).toBe('generic')
    expect(detectAppIntent('Build a calculator app with keypad')).toBe('generic_react_app')
    expect(detectAppIntent('Create a simple counter app from scratch')).toBe('generic_react_app')
  })
})
