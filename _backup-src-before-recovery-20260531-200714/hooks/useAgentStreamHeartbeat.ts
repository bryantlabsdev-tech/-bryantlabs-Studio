import { useEffect } from 'react'
import { useComposerStore } from '@/store/useComposerStore'
import { emitHeartbeat, clearHeartbeat } from '@/lib/agent/agent-live-stream'

const IDLE_MS = 2000
const TICK_MS = 800

const IDLE_LABELS = [
  'Thinking…',
  'Searching files…',
  'Planning fix…',
  'Analyzing project…',
]

/**
 * When an autonomous run is active but no tool step updated recently,
 * show a live heartbeat label (reduces dead air).
 */
export function useAgentStreamHeartbeat(active: boolean): void {
  useEffect(() => {
    if (!active) {
      clearHeartbeat()
      return
    }

    let labelIdx = 0
    const timer = window.setInterval(() => {
      const { lastActivityAt, streamHeartbeat } = useComposerStore.getState()
      const idle = Date.now() - lastActivityAt
      if (idle < IDLE_MS) {
        if (streamHeartbeat) clearHeartbeat()
        return
      }
      labelIdx = (labelIdx + 1) % IDLE_LABELS.length
      emitHeartbeat(IDLE_LABELS[labelIdx]!)
    }, TICK_MS)

    return () => {
      window.clearInterval(timer)
      clearHeartbeat()
    }
  }, [active])
}
