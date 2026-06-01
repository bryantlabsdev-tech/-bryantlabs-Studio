import type { DomainPack } from '@/lib/agent/domain-packs/types'
import type { TaskRequirement } from '@/lib/agent/task-verification/types'

const NOTES_REQUIREMENTS: TaskRequirement[] = [
  { id: 'notes_list_or_input', label: 'Notes list or input UI', type: 'code', required: true },
  { id: 'notes_add_or_save', label: 'Add or save note action', type: 'code', required: true },
  { id: 'preview_layout_changed', label: 'Layout materially changed', type: 'dom', required: true },
  { id: 'preview_no_placeholder_ui', label: 'No placeholder-only UI', type: 'dom', required: true },
]

export const notesPack: DomainPack = {
  id: 'notes',
  appIntent: 'notes',
  profileId: 'generic_react_ui',
  outcomeChecklistId: 'notes_app',
  requiredClassNames: ['notes-shell', 'notes-list', 'notes-input'],
  forbiddenClassNames: ['calc-shell', 'calc-display', 'calc-grid', 'calc-btn'],
  forbiddenComponentPaths: [
    'NumberButton.tsx',
    'OperatorButton.tsx',
    'ResultDisplay.tsx',
    'ButtonContainer.tsx',
  ],
  detect(objective) {
    const t = objective.toLowerCase()
    if (/\bcalculator\b/.test(t)) return { confidence: 0, reason: null }
    if (/\bnotes\s+app\b/.test(t)) return { confidence: 0.95, reason: 'notes app' }
    if (/\bnote[- ]?taking\b/.test(t)) return { confidence: 0.9, reason: 'note-taking' }
    return { confidence: 0, reason: null }
  },
  extractRequirements() {
    return NOTES_REQUIREMENTS.map((r) => ({ ...r }))
  },
}
