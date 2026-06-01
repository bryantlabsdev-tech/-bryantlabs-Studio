import type { AppSettings } from '@/types'
import type { ProjectProfile } from '@/types'
import { streamChatCompletion } from '@/lib/ai'
import { buildInlineAiContext } from '@/lib/ide/inline-ai-context'
import type { SelectionRange } from '@/lib/ide/selection-range'
import { getSurroundingContext, getTextInRange, stripCodeFences } from '@/lib/ide/selection-range'
import { getActiveTierConfig } from '@/store/usePerformanceStore'

export type InlineAiMode =
  | 'edit'
  | 'explain'
  | 'refactor'
  | 'fix'
  | 'docs'
  | 'optimize'
  | 'tests'

export const INLINE_AI_MODE_LABELS: Record<InlineAiMode, string> = {
  edit: 'Edit with AI',
  explain: 'Explain',
  refactor: 'Refactor',
  fix: 'Fix bug',
  docs: 'Add comments',
  optimize: 'Optimize',
  tests: 'Generate tests',
}

const MODE_INSTRUCTIONS: Record<InlineAiMode, string> = {
  edit: 'Apply the user instruction to the selected code only.',
  explain: 'Explain what the selected code does clearly and concisely.',
  refactor: 'Refactor the selected code for clarity and maintainability. Keep behavior equivalent.',
  fix: 'Fix bugs or errors in the selected code.',
  docs: 'Add or improve documentation/comments for the selected code only.',
  optimize: 'Optimize the selected code for performance and readability without changing behavior.',
  tests: 'Generate focused unit tests for the selected code. Return only test code that replaces the selection or augments it as appropriate.',
}

const DEFAULT_INSTRUCTIONS: Partial<Record<InlineAiMode, string>> = {
  refactor: 'Refactor this selection for clarity',
  fix: 'Fix any errors in this selection',
  docs: 'Add concise documentation',
  explain: 'Explain this code',
  optimize: 'Optimize this selection',
  tests: 'Generate unit tests for this selection',
}

export function getDefaultInstruction(mode: InlineAiMode): string {
  return DEFAULT_INSTRUCTIONS[mode] ?? ''
}

export function buildSelectionEditMessages(
  filePath: string,
  fileContent: string,
  range: SelectionRange,
  selectionText: string,
  instruction: string,
  mode: InlineAiMode,
  systemContext: string
): { role: 'system' | 'user'; content: string }[] {
  const { before, after } = getSurroundingContext(fileContent, range, 8)
  const isExplain = mode === 'explain'

  const outputRule = isExplain
    ? 'Return a clear explanation in plain text or markdown. Do not wrap in code fences unless showing code examples.'
    : `Return ONLY the replacement code for the selection — no markdown fences, no explanations, no file path headers.
The replacement must be valid as a drop-in substitute for the selected text only. Preserve indentation.`

  const userPrompt = `INLINE ${mode.toUpperCase()} — File: \`${filePath}\`

${MODE_INSTRUCTIONS[mode]}

User instruction: ${instruction || '(use best judgment for this mode)'}

Context before selection:
\`\`\`
${before.slice(-1000)}
\`\`\`

Selected code (EDIT THIS):
\`\`\`
${selectionText.slice(0, 3500)}
\`\`\`

Context after selection:
\`\`\`
${after.slice(0, 1000)}
\`\`\`

${outputRule}`

  return [
    {
      role: 'system',
      content: `${systemContext}\n\nYou are a precise in-editor coding assistant. Never invent files or APIs not in context.`,
    },
    { role: 'user', content: userPrompt },
  ]
}

export async function streamSelectionEdit(
  settings: AppSettings,
  project: ProjectProfile,
  filePath: string,
  fileContent: string,
  range: SelectionRange,
  instruction: string,
  mode: InlineAiMode,
  onDelta: (text: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const selectionText = getTextInRange(fileContent, range)
  const systemContext = await buildInlineAiContext(
    project,
    filePath,
    fileContent,
    range,
    selectionText
  )

  const messages = buildSelectionEditMessages(
    filePath,
    fileContent,
    range,
    selectionText,
    instruction,
    mode,
    systemContext
  )

  const tier = getActiveTierConfig()
  const raw = await streamChatCompletion(settings, messages, onDelta, {
    mode: 'refactor',
    signal,
    temperature: tier.temperatureCoding,
  })

  return mode === 'explain' ? raw.trim() : stripCodeFences(raw)
}
