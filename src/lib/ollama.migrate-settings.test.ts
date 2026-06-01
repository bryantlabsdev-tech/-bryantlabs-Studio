import { describe, expect, it } from 'vitest'
import { migrateLegacySettings } from '@/lib/ollama'

describe('migrateLegacySettings anthropic fields', () => {
  it('preserves anthropic provider and custom model fields', () => {
    const migrated = migrateLegacySettings({
      id: 'settings',
      model: 'qwen2.5-coder:3b',
      codingModel: 'qwen2.5-coder:3b',
      generalModel: 'llama3.2:3b',
      temperature: 0.3,
      ollamaBaseUrl: 'http://localhost:11434',
      aiProvider: 'anthropic',
      anthropicApiKey: 'sk-ant-live',
      anthropicModel: 'claude-sonnet-4-20250514',
      anthropicCustomModelId: 'claude-sonnet-custom',
      anthropicTemperature: 0.4,
      anthropicAutoFallbackModel: false,
    })

    expect(migrated.aiProvider).toBe('anthropic')
    expect(migrated.anthropicApiKey).toBe('sk-ant-live')
    expect(migrated.anthropicModel).toBe('claude-sonnet-4-20250514')
    expect(migrated.anthropicCustomModelId).toBe('claude-sonnet-custom')
    expect(migrated.anthropicTemperature).toBe(0.4)
    expect(migrated.anthropicAutoFallbackModel).toBe(false)
  })
})
