import { cn } from '@/lib/utils'
import { useDragResize } from '@/hooks/useDragResize'

interface ResizeHandleProps {
  axis: 'horizontal' | 'vertical'
  getValue: () => number
  onChange: (next: number) => void
  invert?: boolean
  className?: string
  title?: string
}

export function ResizeHandle({
  axis,
  getValue,
  onChange,
  invert,
  className,
  title = 'Drag to resize',
}: ResizeHandleProps) {
  const onMouseDown = useDragResize({ axis, getStartValue: getValue, onChange, invert })

  return (
    <div
      role="separator"
      aria-orientation={axis === 'horizontal' ? 'horizontal' : 'vertical'}
      title={title}
      onMouseDown={onMouseDown}
      className={cn(
        'group shrink-0 z-20 transition-colors duration-150',
        axis === 'horizontal'
          ? 'h-2 w-full cursor-row-resize hover:bg-violet-500/20 active:bg-violet-500/35'
          : 'w-2 h-full cursor-col-resize hover:bg-violet-500/20 active:bg-violet-500/35',
        className
      )}
    >
      <div
        className={cn(
          'opacity-0 group-hover:opacity-100 transition-opacity duration-150 bg-violet-400/50 rounded-full mx-auto',
          axis === 'horizontal' ? 'h-0.5 w-12 mt-0.5' : 'w-0.5 h-12 my-auto'
        )}
      />
    </div>
  )
}
