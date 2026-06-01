import { useCallback, useState, type ReactNode } from 'react'
import { ResizeHandle } from '@/components/layout/ResizeHandle'
import {
  clampComposerConversationHeight,
  loadComposerConversationHeight,
  persistComposerConversationHeight,
} from '@/lib/layout/panel-bounds'

interface ComposerAgentLayoutProps {
  conversation: ReactNode
  main: ReactNode
  footer: ReactNode
}

/** Vertical agent stack: conversation → stream → composer (terminal lives in center column). */
export function ComposerAgentLayout({
  conversation,
  main,
  footer,
}: ComposerAgentLayoutProps) {
  const [conversationHeight, setConversationHeight] = useState(loadComposerConversationHeight)

  const onConversationResize = useCallback((h: number) => {
    const next = clampComposerConversationHeight(h)
    setConversationHeight(next)
    persistComposerConversationHeight(next)
  }, [])

  return (
    <div className="flex flex-1 flex-col min-h-0 h-full w-full overflow-hidden">
      <div
        className="relative shrink-0 border-b border-bl-border/15 overflow-hidden flex flex-col min-h-0"
        style={{ height: conversationHeight }}
      >
        <div className="flex-1 min-h-0 overflow-hidden">{conversation}</div>
        <ResizeHandle
          axis="horizontal"
          getValue={() => conversationHeight}
          onChange={onConversationResize}
          className="absolute left-0 right-0 bottom-0 z-10"
          title="Resize conversation"
        />
      </div>

      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">{main}</div>

      <footer className="shrink-0 border-t border-bl-border/15 composer-task-dock composer-footer-safe">
        {footer}
      </footer>
    </div>
  )
}
