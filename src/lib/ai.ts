/** Public AI entry — routes between Ollama (local) and cloud providers. */
export {
  streamChatCompletion,
  completeChat,
  resolveProviderForRequest,
  shouldUseGeminiCloud,
  shouldUseOpenRouterCloud,
  shouldUseGroqCloud,
  setCloudConsentConfirmHandler,
  AIError,
} from '@/lib/ai/router'
export type {
  ChatCompletionMessage,
  StreamOptions,
  AIRequestKind,
  AIProviderResolution,
} from '@/lib/ai/types'
