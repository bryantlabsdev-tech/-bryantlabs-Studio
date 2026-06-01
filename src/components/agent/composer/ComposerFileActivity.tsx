import { memo } from 'react'
import { FileCode, Eye, Pencil, CheckCircle, AlertCircle, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useComposerStore } from '@/store/useComposerStore'
import type { ComposerFileActivity, ComposerFileStatus } from '@/types/composer'

const STATUS_STYLE: Record<ComposerFileStatus, string> = {
  reading: 'border-bl-border/40 bg-bl-surface/30 text-bl-muted',
  selected: 'border-violet-500/25 bg-violet-500/5 text-bl-text',
  editing: 'border-violet-400/50 bg-violet-500/12 text-violet-200 composer-file-editing',
  modified: 'border-emerald-500/35 bg-emerald-500/8 text-emerald-200/90',
  verified: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  error: 'border-red-500/35 bg-red-500/10 text-red-300',
  rejected: 'border-bl-border/30 bg-bl-surface/20 text-bl-muted line-through opacity-60',
}

const STATUS_LABEL: Record<ComposerFileStatus, string> = {
  reading: 'reading',
  selected: 'selected',
  editing: 'editing',
  modified: 'modified',
  verified: 'verified',
  error: 'error',
  rejected: 'rejected',
}

interface ComposerFileActivityProps {
  activities: ComposerFileActivity[]
  selectedPath?: string | null
  onSelect?: (path: string) => void
  onOpenInEditor?: (path: string) => void
  onReject?: (path: string) => void
  rejectedPaths?: string[]
}

export const ComposerFileActivityPanel = memo(function ComposerFileActivityPanel({
  activities,
  selectedPath,
  onSelect,
  onOpenInEditor,
  onReject,
  rejectedPaths = [],
}: ComposerFileActivityProps) {
  const streamingPatchId = useComposerStore((s) => s.streamingPatchId)
  const editingPath =
    activities.find((a) => a.status === 'editing')?.path ??
    (streamingPatchId
      ? activities.find((a) => a.status === 'editing')?.path
      : null) ??
    null

  if (!activities.length) {
    return (
      <p className="text-[10px] text-bl-muted/70 px-1 ide-empty-state py-2 rounded-md">
        Files touched will appear here as the agent works.
      </p>
    )
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[9px] uppercase tracking-wider font-medium text-bl-muted/80">
          File activity
        </p>
        {editingPath && (
          <p className="text-[9px] text-violet-300/90 truncate max-w-[55%] font-mono" title={editingPath}>
            Editing {editingPath.split('/').pop()}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
        {activities.map((a, i) => (
          <FileActivityCard
            key={`${a.path}:${a.status}:${i}`}
            activity={a}
            isEditing={editingPath === a.path}
            selected={selectedPath === a.path}
            rejected={rejectedPaths.includes(a.path)}
            onSelect={onSelect}
            onOpenInEditor={onOpenInEditor}
            onReject={onReject}
          />
        ))}
      </div>
    </div>
  )
})

const FileActivityCard = memo(function FileActivityCard({
  activity: a,
  isEditing,
  selected,
  rejected,
  onSelect,
  onOpenInEditor,
  onReject,
}: {
  activity: ComposerFileActivity
  isEditing: boolean
  selected: boolean
  rejected: boolean
  onSelect?: (path: string) => void
  onOpenInEditor?: (path: string) => void
  onReject?: (path: string) => void
}) {
  const status = rejected ? 'rejected' : isEditing ? 'editing' : a.status

  return (
    <div
      className={cn(
        'rounded-md border px-1.5 py-1 text-[10px] transition-all duration-200 min-w-[118px] max-w-[176px] composer-file-card',
        STATUS_STYLE[status],
        selected && 'ring-1 ring-violet-400/40',
        isEditing && 'shadow-[0_0_12px_rgba(139,92,246,0.15)]'
      )}
    >
      <button type="button" className="w-full text-left" onClick={() => onSelect?.(a.path)}>
        <div className="flex items-center gap-1">
          <FileCode className="h-3 w-3 shrink-0 opacity-80" />
          <span className="font-mono font-medium truncate">{a.fileName}</span>
          <StatusIcon status={status} />
        </div>
        <span className="text-[9px] opacity-75 block truncate mt-0.5">{a.reason}</span>
        <span className="text-[8px] uppercase tracking-wide opacity-55">{STATUS_LABEL[status]}</span>
      </button>
      {(onOpenInEditor || onReject) && (
        <div className="flex gap-1 mt-1 pt-1 border-t border-white/5">
          {onOpenInEditor && (
            <ChipBtn icon={Eye} label="Open" onClick={() => onOpenInEditor(a.path)} />
          )}
          {onReject && !rejected && (
            <ChipBtn icon={XCircle} label="Reject" onClick={() => onReject(a.path)} />
          )}
        </div>
      )}
    </div>
  )
})

function StatusIcon({ status }: { status: ComposerFileStatus }) {
  if (status === 'editing') return <Pencil className="h-3 w-3 shrink-0 animate-pulse text-violet-300" />
  if (status === 'modified' || status === 'verified')
    return <CheckCircle className="h-3 w-3 shrink-0 text-emerald-400/80" />
  if (status === 'error') return <AlertCircle className="h-3 w-3 shrink-0 text-red-400" />
  return null
}

function ChipBtn({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Eye
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-white/[0.06] transition-colors"
    >
      <Icon className="h-2.5 w-2.5" />
      {label}
    </button>
  )
}
