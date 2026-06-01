import type { PathConfidenceLabel } from '@/types/agent'
import { cn } from '@/lib/utils'

const STYLES: Record<PathConfidenceLabel, string> = {
  'VERIFIED PATH': 'text-bl-success border-bl-success/40 bg-bl-success/10',
  'INFERRED PATH': 'text-bl-warning border-bl-warning/40 bg-bl-warning/10',
  'NOT FOUND': 'text-bl-danger border-bl-danger/40 bg-bl-danger/10',
}

interface PathConfidenceTagProps {
  confidence: PathConfidenceLabel
  originalPath?: string
  className?: string
}

export function PathConfidenceTag({
  confidence,
  originalPath,
  className,
}: PathConfidenceTagProps) {
  return (
    <span className={cn('inline-flex flex-col gap-0.5', className)}>
      <span
        className={cn(
          'text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded border w-fit',
          STYLES[confidence]
        )}
      >
        {confidence}
      </span>
      {originalPath && (
        <span className="text-[10px] text-bl-muted font-mono line-through">
          was: {originalPath}
        </span>
      )}
    </span>
  )
}
