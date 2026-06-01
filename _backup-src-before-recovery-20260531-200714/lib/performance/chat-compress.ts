import type { ChatMessage } from '@/types'
import { getActiveTierConfig } from '@/store/usePerformanceStore'

/** Trim chat history for Ollama — keep recent turns, summarize older ones */
export function compressChatMessages(messages: ChatMessage[]): { role: 'user' | 'assistant'; content: string }[] {
  const cfg = getActiveTierConfig()
  const maxTurns = cfg.tier === 'fast' ? 6 : cfg.tier === 'balanced' ? 10 : 16
  const maxCharsPerMsg = cfg.tier === 'fast' ? 1200 : cfg.tier === 'balanced' ? 2400 : 4000

  const recent = messages.slice(-maxTurns)
  const dropped = messages.length - recent.length

  const mapped = recent.map((m) => ({
    role: m.role as 'user' | 'assistant',
    content:
      m.content.length > maxCharsPerMsg
        ? m.content.slice(0, maxCharsPerMsg) + '\n…(truncated)'
        : m.content,
  }))

  if (dropped > 0) {
    mapped.unshift({
      role: 'assistant',
      content: `[Earlier ${dropped} message(s) omitted for speed — ask to recap if needed.]`,
    })
  }

  return mapped
}
