import type { AppSettings } from '@/types'

export const ANTHROPIC_API_BASE = 'https://api.anthropic.com/v1/messages'
export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-4-20250514'
export const DEFAULT_ANTHROPIC_TEMPERATURE = 0.2

export interface AnthropicModelEntry {
  id: string
  label: string
  aliases?: string[]
}

export const ANTHROPIC_MODEL_REGISTRY: readonly AnthropicModelEntry[] = [
  {
    id: 'claude-sonnet-4-20250514',
    label: 'Claude Sonnet 4',
    aliases: ['claude-sonnet-4', 'claude-4-sonnet', 'claude-sonnet-4-latest'],
  },
  {
    id: 'claude-3-7-sonnet-latest',
    label: 'Claude 3.7 Sonnet',
    aliases: ['claude-3-7-sonnet'],
  },
  {
    id: 'claude-3-5-haiku-latest',
    label: 'Claude 3.5 Haiku',
    aliases: ['claude-3-5-haiku'],
  },
] as const

export const ANTHROPIC_SUGGESTED_MODELS = ANTHROPIC_MODEL_REGISTRY.map((m) => m.id)

export function hasAnthropicApiKey(settings: AppSettings): boolean {
  return Boolean(settings.anthropicApiKey?.trim())
}

export function isAnthropicEnabled(settings: AppSettings): boolean {
  if (settings.cloudBoostDisabled) return false
  if (settings.aiProvider !== 'anthropic') return false
  return hasAnthropicApiKey(settings)
}

export function resolveAnthropicModel(settings: AppSettings, override?: string): string {
  const custom = settings.anthropicCustomModelId?.trim()
  const model = (custom || override || settings.anthropicModel || DEFAULT_ANTHROPIC_MODEL).trim()
  return model || DEFAULT_ANTHROPIC_MODEL
}

export function resolveAnthropicEffectiveModel(settings: AppSettings): string {
  return resolveAnthropicModel(settings)
}

export function resolveAnthropicModelList(settings: AppSettings): string[] {
  const current = resolveAnthropicModel(settings)
  const models: string[] = [...ANTHROPIC_SUGGESTED_MODELS]
  if (current && !models.includes(current)) models.unshift(current)
  return [...new Set(models)]
}

export function resolveAnthropicModelDisplayList(settings: AppSettings): AnthropicModelEntry[] {
  const current = resolveAnthropicModel(settings)
  const byId = new Map(ANTHROPIC_MODEL_REGISTRY.map((m) => [m.id, m]))
  const list: AnthropicModelEntry[] = [...ANTHROPIC_MODEL_REGISTRY]
  if (current && !byId.has(current)) {
    list.unshift({ id: current, label: `Custom (${current})` })
  }
  return list
}

export function normalizeAnthropicModelId(input: string): string {
  const value = input.trim()
  if (!value) return DEFAULT_ANTHROPIC_MODEL
  const exact = ANTHROPIC_MODEL_REGISTRY.find((m) => m.id === value)
  if (exact) return exact.id
  const alias = ANTHROPIC_MODEL_REGISTRY.find((m) => m.aliases?.includes(value))
  if (alias) return alias.id
  return value
}

/**
 * Some newer Claude models reject `temperature` as deprecated.
 * Omit the field entirely when unsupported.
 */
export function supportsAnthropicTemperature(modelId: string): boolean {
  const id = normalizeAnthropicModelId(modelId).toLowerCase()
  if (id.includes('claude-opus-4')) return false
  if (id.includes('claude-sonnet-4')) return false
  return true
}

export function stripUnsupportedAnthropicParams<T>(
  payload: T,
  modelId: string
): { payload: T; strippedParams: string[] } {
  if (supportsAnthropicTemperature(modelId)) {
    return { payload, strippedParams: [] }
  }

  const strippedParams: string[] = []

  function walk(value: unknown, path: string): unknown {
    if (Array.isArray(value)) {
      return value.map((v, i) => walk(v, `${path}[${i}]`))
    }
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        const nextPath = path ? `${path}.${k}` : k
        if (k === 'temperature') {
          strippedParams.push(nextPath)
          continue
        }
        out[k] = walk(v, nextPath)
      }
      return out
    }
    return value
  }

  return { payload: walk(payload, '') as T, strippedParams }
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  const dp = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  )
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost
      )
    }
  }
  return dp[a.length]![b.length]!
}

export function suggestClosestAnthropicModel(input: string): string {
  const normalized = input.trim()
  if (!normalized) return DEFAULT_ANTHROPIC_MODEL
  const ids = ANTHROPIC_MODEL_REGISTRY.map((m) => m.id)
  let best = ids[0] ?? DEFAULT_ANTHROPIC_MODEL
  let bestScore = Number.POSITIVE_INFINITY
  for (const id of ids) {
    const score = levenshtein(normalized, id)
    if (score < bestScore) {
      bestScore = score
      best = id
    }
  }
  return best
}

export async function fetchAnthropicModelCatalog(
  apiKey: string
): Promise<AnthropicModelEntry[] | null> {
  const key = apiKey.trim()
  if (!key) return null
  try {
    const response = await fetch('https://api.anthropic.com/v1/models', {
      method: 'GET',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    })
    if (!response.ok) return null
    const json = (await response.json()) as {
      data?: Array<{ id?: string; display_name?: string }>
    }
    const entries = (json.data ?? [])
      .map((m) => ({ id: m.id?.trim() ?? '', label: (m.display_name ?? m.id ?? '').trim() }))
      .filter((m) => m.id && m.label)
    return entries.length ? entries : null
  } catch {
    return null
  }
}

export function maskAnthropicApiKey(key: string): string {
  const k = key.trim()
  if (!k) return ''
  if (k.length <= 8) return '••••••••'
  return `${k.slice(0, 4)}${'•'.repeat(Math.min(12, k.length - 8))}${k.slice(-4)}`
}
