export const GROQ_MODEL_UNAVAILABLE_MESSAGE =
  'Model unavailable — choose another Groq model'

export function isGroqModelUnavailableMessage(message: string): boolean {
  const lower = message.toLowerCase()
  return (
    /model.*not found/i.test(message) ||
    /does not exist/i.test(lower) ||
    /invalid model/i.test(lower) ||
    /model_decommissioned/i.test(lower) ||
    /no such model/i.test(lower)
  )
}
