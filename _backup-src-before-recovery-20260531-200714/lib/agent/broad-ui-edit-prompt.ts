import type { FileEditPolicyResolution } from '@/lib/agent/edit-policy-resolver'
import { isMainAppEntryPath } from '@/lib/agent/broad-ui-app-policy'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export function requiresBroadUiFullContentForm(
  policy: FileEditPolicyResolution | undefined
): boolean {
  return (
    policy?.broadUiRebuild === true &&
    policy.selectedPolicy === 'fullContentAllowed' &&
    policy.allowFullRewrite === true &&
    policy.disableSurgicalRestrictions === true
  )
}

export function buildBroadUiFullContentPathReminder(path: string): string | null {
  const norm = (normalizeRepoPath(path) || path).toLowerCase()
  if (isMainAppEntryPath(norm)) {
    return `Return ONLY the entire src/App.tsx file (not JSX alone). fullContent must include export default function App() and return (...):
{
  "path": "src/App.tsx",
  "fullContent": "<entire valid App.tsx module with imports + export default function App>",
  "allowFullRewrite": true,
  "summary": "Replace App with calculator UI"
}`
  }
  if (norm.endsWith('index.css') || norm.endsWith('app.css')) {
    return `Return ONLY:
{
  "path": "src/index.css",
  "fullContent": "<entire valid CSS stylesheet>",
  "allowFullRewrite": true,
  "summary": "Replace styles with calculator layout"
}`
  }
  return null
}
