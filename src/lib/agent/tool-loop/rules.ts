import { readProjectFile } from '@/lib/ide/files'

const RULE_FILES = ['AGENTS.md', '.cursorrules', 'CURSOR.md', '.cursor/rules']

/** Load project rules for agent context (first match wins). */
export async function loadProjectRules(projectId: string): Promise<string> {
  for (const name of RULE_FILES) {
    const res = await readProjectFile(projectId, name)
    if (res.ok && res.content?.trim()) {
      return res.content.trim().slice(0, 4000)
    }
  }
  return ''
}
