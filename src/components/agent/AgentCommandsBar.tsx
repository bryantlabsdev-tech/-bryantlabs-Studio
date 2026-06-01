import { Terminal } from 'lucide-react'
import { CopyButton } from '@/components/ui/CopyButton'
import { copyToClipboard } from '@/lib/utils'
import { Button } from '@/components/ui/Button'

interface AgentCommandsBarProps {
  commands: string[]
}

export function AgentCommandsBar({ commands }: AgentCommandsBarProps) {
  if (commands.length === 0) return null

  const all = commands.join('\n')

  async function copyAll() {
    await copyToClipboard(all)
  }

  return (
    <div className="border-t border-bl-border bg-bl-surface px-3 py-2 shrink-0">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs font-semibold flex items-center gap-1.5 text-bl-muted">
          <Terminal className="h-3.5 w-3.5" />
          Suggested commands (copy & run manually — never auto-run)
        </p>
        <Button variant="ghost" size="sm" onClick={copyAll} type="button">
          Copy all
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {commands.map((cmd) => (
          <div
            key={cmd}
            className="flex items-center gap-1 rounded-lg border border-bl-border bg-bl-surface-2 px-2 py-1"
          >
            <code className="text-xs font-mono">{cmd}</code>
            <CopyButton text={cmd} label="" size="sm" />
          </div>
        ))}
      </div>
    </div>
  )
}
