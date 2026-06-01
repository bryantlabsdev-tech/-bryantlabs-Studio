import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import type { ProjectProfile } from '@/types'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { TextArea } from '@/components/ui/TextArea'
import {
  buildRulesToText,
  normalizeProjectProfile,
  parseBuildRulesFromText,
} from '@/lib/projects'

export interface ProjectProfilePanelProps {
  project: ProjectProfile
  onSave: (project: ProjectProfile) => Promise<void>
  compact?: boolean
}

export function ProjectProfilePanel({ project, onSave, compact }: ProjectProfilePanelProps) {
  const [draft, setDraft] = useState(() => normalizeProjectProfile(project))
  const [rulesText, setRulesText] = useState(() => buildRulesToText(draft.buildRules))
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const next = normalizeProjectProfile(project)
    setDraft(next)
    setRulesText(buildRulesToText(next.buildRules))
  }, [project.id, project.updatedAt])

  async function handleSave() {
    setSaving(true)
    try {
      const toSave = normalizeProjectProfile({
        ...draft,
        buildRules: parseBuildRulesFromText(rulesText),
        updatedAt: Date.now(),
      })
      await onSave(toSave)
      setDraft(toSave)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Project Profile</h3>
          <p className="text-xs text-bl-muted mt-0.5">
            Auto-injected into every agent run — what you are building and how to edit safely.
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => void handleSave()} disabled={saving}>
          <Save className="h-3.5 w-3.5" />
          {saved ? 'Saved' : saving ? 'Saving…' : 'Save profile'}
        </Button>
      </div>

      <Input
        label="Project name"
        value={draft.name}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
      />

      <Input
        label="Project type"
        value={draft.projectType}
        onChange={(e) => setDraft({ ...draft, projectType: e.target.value })}
        placeholder='e.g. "Calculator App"'
      />

      <TextArea
        label="Current goal"
        rows={compact ? 2 : 3}
        value={draft.currentGoal}
        onChange={(e) => setDraft({ ...draft, currentGoal: e.target.value })}
        placeholder='e.g. "Build a simple working calculator app"'
      />

      <TextArea
        label="Tech stack"
        rows={compact ? 2 : 2}
        value={draft.techStack}
        onChange={(e) => setDraft({ ...draft, techStack: e.target.value })}
        placeholder="React + TypeScript + Vite"
      />

      <TextArea
        label="Build rules"
        rows={compact ? 4 : 5}
        value={rulesText}
        onChange={(e) => setRulesText(e.target.value)}
        placeholder="One rule per line"
      />
      <p className="text-[10px] text-bl-muted -mt-2">
        One rule per line. Defaults apply if empty on save.
      </p>
    </div>
  )
}
