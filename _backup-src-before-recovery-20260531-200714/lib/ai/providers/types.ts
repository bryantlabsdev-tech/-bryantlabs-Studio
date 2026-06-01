import type { AppSettings } from '@/types'
import type {
  AICompleteResult,
  ChatCompletionMessage,
  StreamOptions,
} from '@/lib/ai/types'

export interface AIProvider {
  readonly id: 'ollama' | 'gemini' | 'openrouter' | 'groq' | 'anthropic'
  streamChatCompletion(
    settings: AppSettings,
    messages: ChatCompletionMessage[],
    onDelta: (text: string) => void,
    options?: StreamOptions
  ): Promise<AICompleteResult>
}
