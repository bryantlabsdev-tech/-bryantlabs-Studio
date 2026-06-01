import { useCallback, useRef } from 'react'

/** Pointer-driven resize — captures base value at mousedown. */
export function useDragResize(opts: {
  axis: 'horizontal' | 'vertical'
  getStartValue: () => number
  onChange: (next: number) => void
  invert?: boolean
}) {
  const dragging = useRef(false)

  return useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      dragging.current = true
      const startPos = opts.axis === 'horizontal' ? e.clientY : e.clientX
      const startValue = opts.getStartValue()

      function onMove(ev: MouseEvent) {
        if (!dragging.current) return
        const current = opts.axis === 'horizontal' ? ev.clientY : ev.clientX
        let delta = current - startPos
        if (opts.invert) delta = -delta
        opts.onChange(startValue + delta)
      }

      function onUp() {
        dragging.current = false
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        document.body.classList.remove('ide-resizing')
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }

      document.body.style.cursor =
        opts.axis === 'horizontal' ? 'row-resize' : 'col-resize'
      document.body.style.userSelect = 'none'
      document.body.classList.add('ide-resizing')
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [opts]
  )
}
