import type { AppSettings } from '@/types'
import type { ProjectProfile } from '@/types'
import { completeChat } from '@/lib/ai'
import { buildAssistantSystemPrompt } from '@/lib/assistant-context'

export interface InlineEditResult {
  proposedContent: string
  summary: string
}

export async function generateInlineEdit(
  settings: AppSettings,
  project: ProjectProfile,
  filePath: string,
  currentContent: string,
  instruction: string,
  relatedSnippets: { path: string; content: string }[] = []
): Promise<InlineEditResult> {
  const systemContext = await buildAssistantSystemPrompt({
    project,
    userQuery: `${instruction} (file: ${filePath})`,
    mode: 'ask-repo',
    includeRepo: true,
    priorityPaths: [filePath],
  })

  const relatedBlock =
    relatedSnippets.length > 0
      ? `\n\nRelated files:\n${relatedSnippets
          .map((s) => `### ${s.path}\n\`\`\`\n${s.content.slice(0, 2000)}\n\`\`\``)
          .join('\n')}`
      : ''

  const userPrompt = `INLINE EDIT — Modify ONLY the file below. Return the COMPLETE updated file content.

Instruction: ${instruction}

File: ${filePath}
${relatedBlock}

Current file content:
\`\`\`
${currentContent}
\`\`\`

Rules:
- Return ONLY the full updated file content inside a single markdown code fence
- No explanations outside the fence
- Do not invent imports/files not in context
- Preserve unrelated code`

  const raw = await completeChat(
    settings,
    [
      {
        role: 'system',
        content: `${systemContext}\n\nYou are editing a single file. Output the complete new file in one code block.`,
      },
      { role: 'user', content: userPrompt },
    ],
    { mode: 'ask-repo' }
  )

  const fence = raw.match(/```(?:\w+)?\s*([\s\S]*?)```/)
  const proposedContent = fence ? fence[1].trim() : raw.trim()
  const summary = instruction.slice(0, 120)

  return { proposedContent, summary }
}
