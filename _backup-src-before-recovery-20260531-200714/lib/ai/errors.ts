export class AIError extends Error {
  readonly code:
    | 'OLLAMA_OFFLINE'
    | 'GEMINI_OFFLINE'
    | 'GEMINI_RATE_LIMIT'
    | 'OPENROUTER_OFFLINE'
    | 'OPENROUTER_INVALID_KEY'
    | 'OPENROUTER_NO_CREDITS'
    | 'OPENROUTER_RATE_LIMIT'
    | 'OPENROUTER_UNAVAILABLE'
    | 'OPENROUTER_MODEL_UNAVAILABLE'
    | 'GROQ_OFFLINE'
    | 'GROQ_INVALID_KEY'
    | 'GROQ_QUOTA_EXCEEDED'
    | 'GROQ_RATE_LIMIT'
    | 'GROQ_UNAVAILABLE'
    | 'GROQ_MODEL_UNAVAILABLE'
    | 'ANTHROPIC_OFFLINE'
    | 'ANTHROPIC_INVALID_KEY'
    | 'ANTHROPIC_QUOTA_EXCEEDED'
    | 'ANTHROPIC_RATE_LIMIT'
    | 'ANTHROPIC_UNAVAILABLE'
    | 'ANTHROPIC_MODEL_UNAVAILABLE'
    | 'CLOUD_CONSENT_DENIED'
    | 'CLOUD_PROMPT_TOO_LARGE'
    | 'NETWORK'
    | 'API'
    | 'UNKNOWN'

  /** Seconds until a retry is recommended (cloud quota / rate limit). */
  readonly retryAfterSeconds?: number

  constructor(
    message: string,
    code:
      | 'OLLAMA_OFFLINE'
      | 'GEMINI_OFFLINE'
      | 'GEMINI_RATE_LIMIT'
      | 'OPENROUTER_OFFLINE'
      | 'OPENROUTER_INVALID_KEY'
      | 'OPENROUTER_NO_CREDITS'
      | 'OPENROUTER_RATE_LIMIT'
      | 'OPENROUTER_UNAVAILABLE'
      | 'OPENROUTER_MODEL_UNAVAILABLE'
      | 'GROQ_OFFLINE'
      | 'GROQ_INVALID_KEY'
      | 'GROQ_QUOTA_EXCEEDED'
      | 'GROQ_RATE_LIMIT'
      | 'GROQ_UNAVAILABLE'
      | 'GROQ_MODEL_UNAVAILABLE'
      | 'ANTHROPIC_OFFLINE'
      | 'ANTHROPIC_INVALID_KEY'
      | 'ANTHROPIC_QUOTA_EXCEEDED'
      | 'ANTHROPIC_RATE_LIMIT'
      | 'ANTHROPIC_UNAVAILABLE'
      | 'ANTHROPIC_MODEL_UNAVAILABLE'
      | 'CLOUD_CONSENT_DENIED'
      | 'CLOUD_PROMPT_TOO_LARGE'
      | 'NETWORK'
      | 'API'
      | 'UNKNOWN',
    retryAfterSeconds?: number
  ) {
    super(message)
    this.name = 'AIError'
    this.code = code
    if (retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = retryAfterSeconds
    }
  }
}
