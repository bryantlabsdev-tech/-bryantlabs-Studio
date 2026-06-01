import type { AppSettings } from '@/types'
import type { AIProviderId } from '@/lib/ai/types'
import { hasGeminiApiKey } from '@/lib/ai/settings'
import { hasOpenRouterApiKey } from '@/lib/ai/openrouter-settings'
import { hasGroqApiKey } from '@/lib/ai/groq-settings'
import { hasAnthropicApiKey } from '@/lib/ai/anthropic-settings'

export type CloudConsentProvider = Extract<
  AIProviderId,
  'gemini' | 'openrouter' | 'groq' | 'anthropic'
>

function consentMessage(provider: CloudConsentProvider): string {
  const name =
    provider === 'groq'
      ? 'Groq'
      : provider === 'openrouter'
        ? 'OpenRouter'
        : provider === 'anthropic'
          ? 'Anthropic Claude'
        : "Google's Gemini API"
  return (
    `This request may send repo context to ${name}. Continue?\n\n` +
    'Your API key stays on this device. BLAI does not log your key.'
  )
}

export function hasCloudContextConsent(settings: AppSettings): boolean {
  return typeof settings.cloudContextConsentAt === 'number' && settings.cloudContextConsentAt > 0
}

export function messagesIncludeRepoContext(messages: { content: string }[]): boolean {
  const joined = messages.map((m) => m.content).join('\n')
  return (
    /Conversation:/i.test(joined) ||
    /indexed repository/i.test(joined) ||
    /read_file|edit_file|src\//i.test(joined) ||
    joined.length > 800
  )
}

function cloudProviderHasKey(
  settings: AppSettings,
  provider: CloudConsentProvider
): boolean {
  switch (provider) {
    case 'groq':
      return hasGroqApiKey(settings)
    case 'openrouter':
      return hasOpenRouterApiKey(settings)
    case 'gemini':
      return hasGeminiApiKey(settings)
    case 'anthropic':
      return hasAnthropicApiKey(settings)
  }
}

/**
 * Prompt once per session (stored in settings) before first cloud request with repo context.
 */
export async function ensureCloudContextConsent(
  settings: AppSettings,
  messages: { content: string }[],
  confirm: (message: string) => boolean | Promise<boolean>,
  provider: CloudConsentProvider
): Promise<{ ok: boolean; consentGranted?: boolean }> {
  if (settings.cloudBoostDisabled) return { ok: true }
  if (!cloudProviderHasKey(settings, provider)) return { ok: true }
  if (!messagesIncludeRepoContext(messages)) return { ok: true }
  if (hasCloudContextConsent(settings)) return { ok: true }

  const accepted = await confirm(consentMessage(provider))
  if (!accepted) return { ok: false }
  return { ok: true, consentGranted: true }
}
