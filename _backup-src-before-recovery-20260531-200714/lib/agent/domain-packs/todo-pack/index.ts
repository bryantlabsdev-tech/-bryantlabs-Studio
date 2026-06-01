import type { DomainPack } from '@/lib/agent/domain-packs/types'
import type { TaskRequirement } from '@/lib/agent/task-verification/types'

const TODO_REQUIREMENTS: TaskRequirement[] = [
  { id: 'todo_list', label: 'Todo list UI', type: 'code', required: true },
  { id: 'todo_add_item', label: 'Add todo item', type: 'code', required: true },
  { id: 'preview_layout_changed', label: 'Layout materially changed', type: 'dom', required: true },
  { id: 'preview_no_placeholder_ui', label: 'No placeholder-only UI', type: 'dom', required: true },
]

export const todoPack: DomainPack = {
  id: 'todo',
  appIntent: 'todo',
  profileId: 'generic_react_ui',
  outcomeChecklistId: 'todo_app',
  requiredClassNames: ['todo-shell', 'todo-list', 'todo-input'],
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
    if (/\btodo\s+app\b/.test(t)) return { confidence: 0.95, reason: 'todo app' }
    if (/\bto[- ]?do\s+list\b/.test(t)) return { confidence: 0.9, reason: 'todo list' }
    return { confidence: 0, reason: null }
  },
  extractRequirements() {
    return TODO_REQUIREMENTS.map((r) => ({ ...r }))
  },
}
